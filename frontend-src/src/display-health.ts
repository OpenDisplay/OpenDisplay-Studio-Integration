import { chosenLabel } from "./display-schedules";
import { momentText, type Clock } from "./moment-text";
import { paletteOf } from "./palettes";
import { strings } from "./strings";
import type {
  DisplayCapabilities,
  DisplayHealth,
  LastPicture,
  LastSend,
  ScheduledDisplay,
  UsualDashboard,
} from "./types";

/** Says what is wrong with a display, and in which condition it is. Unknown is never wrong. */

export interface Attention {
  text: string;
  icon: string;
}

/** What is known of the health of the displays, by their ID. */
export type Readings = ReadonlyMap<string, DisplayHealth>;

const BATTERY_LOW = "mdi:battery-alert-variant-outline";
const OUT_OF_REACH = "mdi:lan-disconnect";

/** Why a send fails while the dashboard is in this state. */
const FAILURES: Partial<Record<UsualDashboard["state"], LastSend["reason"]>> = {
  broken: "dashboard_broken",
  draft: "dashboard_draft",
  deleted: "dashboard_unknown",
  other_size: "display_size",
};

/** The send that did not arrive, unless it says of the dashboard what is told already. */
export const problemOf = (
  { dashboard }: ScheduledDisplay,
  health?: DisplayHealth
): LastSend | undefined => {
  const problem = health?.lastProblem ?? undefined;
  const isTold =
    problem?.dashboardId === dashboard?.id &&
    problem?.reason === FAILURES[dashboard?.state ?? "ready"];
  return isTold ? undefined : problem;
};

/** Why a display needs attention, the most important reason first. */
export const attentionOf = (
  display: ScheduledDisplay,
  health?: DisplayHealth
): Attention[] => {
  const { battery, dashboard, error, marginsError, isLoaded } = display;
  const text = strings.displays;
  const reasons: Attention[] = [];
  const add = (reason: string, icon: string) =>
    reasons.push({ text: reason, icon });
  if (error ?? marginsError) add(text.damagedInList, "mdi:alert-outline");
  if (dashboard && dashboard.state !== "ready") {
    add(chosenLabel(dashboard), "mdi:file-alert-outline");
  }
  if (problemOf(display, health)) {
    add(text.health.failed, "mdi:image-broken-variant");
  }
  if (battery?.isLow) add(text.battery.low(battery.level), BATTERY_LOW);
  if (!isLoaded) add(text.unreachable, OUT_OF_REACH);
  else if (health?.isReachable === false) {
    add(text.health.unreachable, OUT_OF_REACH);
  }
  return reasons;
};

export const needingAttention = (
  displays: ScheduledDisplay[],
  readings: Readings
): ScheduledDisplay[] =>
  displays.filter(
    (one) => attentionOf(one, readings.get(one.deviceId)).length > 0
  );

export interface LastUpdate {
  /** The one that `text` is about, if it is known. */
  picture?: LastPicture;
  /** When it arrived, or was only handed over. Empty without any. */
  text: string;
  /** That something was handed over since. Nobody knows whether it arrived. */
  newer: string;
}

/** The last picture that arrived. Without one, the last that was only handed over. */
export const lastUpdateOf = (
  { lastDeliveredAt }: ScheduledDisplay,
  health: DisplayHealth | undefined,
  clock: Clock
): LastUpdate => {
  const { lastUpdate, health: words } = strings.displays;
  const confirmed = health?.lastConfirmed;
  const handedOver = health?.lastHandedOver ?? undefined;
  // After a restart only the time is left of a picture that was handed over.
  const sentAt = handedOver?.at ?? lastDeliveredAt;
  const sent = sentAt ? words.lastSent(momentText(sentAt, clock)) : "";
  if (!confirmed) return { picture: handedOver, text: sent, newer: "" };
  const isNewer = Date.parse(sentAt ?? "") > Date.parse(confirmed.at);
  return {
    picture: confirmed,
    text: `${lastUpdate}: ${momentText(confirmed.at, clock)}`,
    newer: isNewer ? sent : "",
  };
};

const partsText = (known: DisplayCapabilities): string => {
  const { parts, noParts, unknownParts } = strings.displays.health;
  const { buttons } = known;
  const all: Array<[name: string, has: boolean | null]> = [
    [parts.buttons(buttons), buttons === null ? null : buttons > 0],
    [parts.touch, known.hasTouch],
    [parts.light, known.hasLight],
    [parts.buzzer, known.hasBuzzer],
    [parts.nfc, known.hasNfc],
    [parts.wifi, known.hasWifi],
    [parts.climate, known.hasClimateSensor],
  ];
  const named = (wanted: boolean | null): string =>
    all
      .filter(([, has]) => has === wanted)
      .map(([name]) => name)
      .join(", ");
  const has = named(true);
  const unknown = named(null);
  if (!unknown) return has || noParts;
  return has ? `${has}. ${unknownParts(unknown)}` : unknownParts(unknown);
};

export interface Fact {
  label: string;
  value: string;
  /** Marks what needs attention. */
  icon?: string;
}

/** The condition of a display in a few words. What nobody knows is told as unknown. */
export const conditionFacts = (
  { power, battery: lastTold }: ScheduledDisplay,
  health: DisplayHealth | undefined,
  clock: Clock
): Fact[] => {
  const { health: text, power: sources, battery: words } = strings.displays;
  const { isReachable, signal, capabilities } = health ?? {};
  // The list only hears of low ones and of those that were charged.
  const battery = health?.battery ?? lastTold;
  const level = battery?.level ?? null;
  const palette = paletteOf(capabilities?.colors ?? []);
  const lastContact = momentText(health?.lastContactAt ?? undefined, clock);
  const facts: Fact[] = [];
  const add = (label: string, value?: string | null | false, icon?: string) =>
    facts.push({ label, value: value || text.unknown, icon });

  if (battery?.isLow) add(sources.battery, words.low(level), BATTERY_LOW);
  else if (power !== "external") {
    add(sources.battery, level !== null && `${level} %`);
  }
  if (isReachable === false) {
    add(text.bluetooth, text.unreachable, OUT_OF_REACH);
  } else add(text.bluetooth, isReachable && text.reachable);
  add(text.signal, typeof signal === "number" && `${signal} dBm`);
  add(text.lastContact, lastContact);
  add(text.firmware, health?.firmware);
  add(text.colors, palette && strings.palettes[palette]);
  add(text.has, capabilities && partsText(capabilities));
  return facts;
};
