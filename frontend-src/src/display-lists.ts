import {
  activeEntries,
  chosenLabel,
  describedDashboard,
  isOver,
  nameOf,
  runningText,
  scheduleOf,
  usualLabel,
} from "./display-schedules";
import { momentText, type Clock } from "./moment-text";
import { strings } from "./strings";
import type { Dashboard, ListEntry, ScheduledDisplay } from "./types";

/**
 * The dashboards that take turns on a display, in words. These are pure functions. The backend
 * decides whose turn it is and until when; nothing of that is worked out here.
 */

export interface ListRow extends ListEntry {
  /** The name, with what is wrong with it. */
  label: string;
  canBeShown: boolean;
  /** Whether it is its turn. Its picture can still be on the way. */
  isTurn: boolean;
}

/**
 * The entry whose turn it is. None while a rule or a pause decides what is shown, and none while
 * the display is not kept up to date, because nothing moves on then.
 */
const turnId = (display: ScheduledDisplay): string | undefined => {
  const { turn, running, pause } = display;
  const goesOn = scheduleOf(display).automatic && !running && !pause;
  return goesOn ? turn?.entryId : undefined;
};

/** The name of a dashboard of a list, with what is wrong with it. */
export const entryLabel = (
  dashboardId: string,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): string => {
  const dashboard = describedDashboard(dashboardId, display, dashboards);
  // The page is not told about broken ones either.
  return dashboard.state === "deleted"
    ? strings.displays.list.unknown
    : chosenLabel(dashboard);
};

/** Each entry in use with what is told about it. The same dashboard can be there twice. */
export const listRows = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): ListRow[] => {
  const nowId = turnId(display);
  return activeEntries(display).map((entry) => {
    const { dashboardId, id } = entry;
    const { state } = describedDashboard(dashboardId, display, dashboards);
    const canBeShown = state === "ready";
    const label = entryLabel(dashboardId, display, dashboards);
    // An entry that is just being stored has no ID yet.
    const isTurn = canBeShown && nowId !== undefined && id === nowId;
    return { ...entry, label, canBeShown, isTurn };
  });
};

/** Until when it is the turn of now. Empty if nobody knows, or once that is over. */
export const turnEnd = ({ turn }: ScheduledDisplay, clock: Clock): string =>
  isOver(turn?.endsAt, clock) ? "" : momentText(turn?.endsAt, clock);

/** What a display shows by itself, or because of a rule. Empty if nobody knows. */
export const shownText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string => {
  const { pause, running, lastDashboardId } = display;
  // It keeps its picture, whatever starts or ends meanwhile.
  if (pause) return nameOf(lastDashboardId ?? "", display, dashboards) ?? "";
  // Once the end is over, an earlier rule may run.
  if (running) return runningText(display, dashboards, clock);
  const usual = usualLabel(display, dashboards);
  const now = listRows(display, dashboards).find(({ isTurn }) => isTurn);
  if (!now) return usual;
  const { turnOf } = strings.displays.list;
  return `${usual} · ${turnOf(now.label, turnEnd(display, clock))}`;
};
