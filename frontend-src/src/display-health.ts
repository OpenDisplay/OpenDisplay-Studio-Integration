import { momentText, type Clock } from "./moment-text";
import { strings } from "./strings";
import type { DisplayHealth, LastSend, ScheduledDisplay } from "./types";

/** Says what is wrong with a display. Unknown is never wrong. */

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
const problemOf = (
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
