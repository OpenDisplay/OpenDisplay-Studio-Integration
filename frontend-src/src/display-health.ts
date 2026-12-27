import { momentText, type Clock } from "./moment-text";
import { paletteOf } from "./palettes";
import { strings } from "./strings";
import type {
  DisplayCapabilities,
  DisplayHealth,
  LastSend,
  ScheduledDisplay,
} from "./types";

/** Says what is wrong with a display, and in which condition it is. Unknown is never wrong. */

export interface Attention {
  text: string;
  icon: string;
}

/** Failures that end once the dashboard is another one. */
const ABOUT_DASHBOARD = new Set<LastSend["reason"]>([
  "dashboard_broken",
  "dashboard_draft",
  "dashboard_unknown",
  "display_size",
]);

/** The send that did not arrive, unless it says of the dashboard what is told already. */
export const problemOf = (
  { dashboard }: ScheduledDisplay,
  health?: DisplayHealth
): LastSend | undefined => {
  const problem = health?.lastProblem ?? undefined;
  const isTold =
    problem &&
    ABOUT_DASHBOARD.has(problem.reason) &&
    dashboard?.id === problem.dashboardId &&
    dashboard.state !== "ready";
  return isTold ? undefined : problem;
};

const isUnreachable = (
  { isLoaded }: ScheduledDisplay,
  health?: DisplayHealth
): boolean => !isLoaded || health?.isReachable === false;

/** Why a display needs attention, the most important reason first. */
export const attentionOf = (
  display: ScheduledDisplay,
  health?: DisplayHealth
): Attention[] => {
  const { battery, dashboard, error, marginsError } = display;
  const text = strings.displays;
  const { dashboards, notArrived } = text.health;
  const state = dashboard?.state ?? "ready";
  const reasons: Array<Attention | false> = [
    Boolean(error ?? marginsError) && {
      text: text.damagedInList,
      icon: "mdi:alert-outline",
    },
    state !== "ready" && {
      text: dashboards[state],
      icon: "mdi:file-alert-outline",
    },
    problemOf(display, health) !== undefined && {
      text: notArrived,
      icon: "mdi:image-broken-variant",
    },
    Boolean(battery?.isLow) && {
      text: text.battery.low(battery?.level ?? null),
      icon: "mdi:battery-alert-variant-outline",
    },
    isUnreachable(display, health) && {
      text: text.unreachable,
      icon: "mdi:lan-disconnect",
    },
  ];
  return reasons.filter((reason) => reason !== false);
};

const needsAttention = (
  display: ScheduledDisplay,
  health?: DisplayHealth[]
): boolean => {
  const own = health?.find(({ deviceId }) => deviceId === display.deviceId);
  return attentionOf(display, own).length > 0;
};

export const attentionCount = (
  displays: ScheduledDisplay[] = [],
  health?: DisplayHealth[]
): number => displays.filter((one) => needsAttention(one, health)).length;

/** The IDs of the displays, those that need attention first. */
export const attentionFirst = (
  displays: ScheduledDisplay[],
  health?: DisplayHealth[]
): string[] => {
  const isFirst = (one: ScheduledDisplay) => needsAttention(one, health);
  const others = displays.filter((one) => !isFirst(one));
  return [...displays.filter(isFirst), ...others].map(
    ({ deviceId }) => deviceId
  );
};

/** When the last picture arrived, or was only handed over. Empty without one. */
export const lastUpdateText = (
  { lastDeliveredAt }: ScheduledDisplay,
  health: DisplayHealth | undefined,
  clock: Clock
): string => {
  const time = momentText(lastDeliveredAt, clock);
  if (!time) return "";
  const isConfirmed =
    !health || (health.lastConfirmed && !health.lastHandedOver);
  return isConfirmed
    ? `${strings.displays.lastUpdate}: ${time}`
    : strings.displays.health.lastSent(time);
};

/** The weakest signal in dBm that still counts as each. */
const STRONG = -60;
const GOOD = -75;
const WEAK = -90;

const signalText = (signal: number): string => {
  const { strong, good, weak, veryWeak } = strings.displays.health.signals;
  const withNumber = (word: string): string =>
    `${word} (−${Math.abs(signal)} dBm)`;
  if (signal >= STRONG) return withNumber(strong);
  if (signal >= GOOD) return withNumber(good);
  return withNumber(signal >= WEAK ? weak : veryWeak);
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
  const unknown = named(null);
  const has = named(true) || noParts;
  return unknown ? `${has}. ${unknownParts(unknown)}` : has;
};

export interface Fact {
  label: string;
  value: string;
  /** Marks what needs attention. */
  icon?: string;
}

const batteryFact = (
  { power, battery: lastTold }: ScheduledDisplay,
  health?: DisplayHealth
): Fact[] => {
  if (power === "external") return [];
  // The list only hears of low ones and of those that were charged.
  const battery = health?.battery ?? lastTold;
  const { power: sources, battery: text, health: words } = strings.displays;
  const label = sources.battery;
  if (battery?.isLow) {
    const icon = "mdi:battery-alert-variant-outline";
    return [{ label, value: text.low(battery.level), icon }];
  }
  const level = battery?.level ?? null;
  return [{ label, value: level === null ? words.unknown : `${level} %` }];
};

const reachableFact = (
  display: ScheduledDisplay,
  health?: DisplayHealth
): Fact => {
  const { unreachable, health: text } = strings.displays;
  const label = text.bluetooth;
  if (isUnreachable(display, health)) {
    return { label, value: unreachable, icon: "mdi:lan-disconnect" };
  }
  return { label, value: health?.isReachable ? text.reachable : text.unknown };
};

/** The condition of a display in a few words. What nobody knows is told as unknown. */
export const conditionFacts = (
  display: ScheduledDisplay,
  health: DisplayHealth | undefined,
  clock: Clock
): Fact[] => {
  const text = strings.displays.health;
  const capabilities = health?.capabilities;
  const signal = health?.signal ?? null;
  const palette = paletteOf(capabilities?.colors ?? []);
  const fact = (label: string, value?: string | null): Fact => ({
    label,
    value: value || text.unknown,
  });
  return [
    ...batteryFact(display, health),
    reachableFact(display, health),
    fact(text.signal, signal === null ? "" : signalText(signal)),
    fact(
      text.lastContact,
      momentText(health?.lastContactAt ?? undefined, clock)
    ),
    fact(text.model, health?.model),
    fact(text.firmware, health?.firmware),
    ...(capabilities
      ? [fact(text.colors, palette && strings.palettes[palette])]
      : []),
    fact(
      text.has,
      capabilities ? partsText(capabilities) : text.hasOnceReached
    ),
  ];
};
