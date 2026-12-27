import {
  chosenLabel,
  describedDashboard,
  isOver,
  nameOf,
  runningText,
  scheduleOf,
  usesList,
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
  /** Whether it is the one that the display shows by itself now. */
  isNow: boolean;
}

const entriesOf = (display: ScheduledDisplay): ListEntry[] =>
  scheduleOf(display).list ?? [];

/** Each entry with what is told about it. The same dashboard can be there twice. */
export const listRows = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): ListRow[] => {
  const { turn, running, pause } = display;
  return entriesOf(display).map((entry) => {
    const { dashboardId } = entry;
    const dashboard = describedDashboard(dashboardId, display, dashboards);
    const canBeShown = dashboard.state === "ready";
    // The page is not told about broken ones either.
    const isUnknown = dashboard.state === "deleted";
    // A rule shows something else, and in a pause the display keeps what it had.
    const isTurnSeen = usesList(display) && !running && !pause;
    return {
      ...entry,
      label: isUnknown ? strings.displays.list.unknown : chosenLabel(dashboard),
      canBeShown,
      isNow: isTurnSeen && canBeShown && entry.id === turn?.entryId,
    };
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
  const now = listRows(display, dashboards).find(({ isNow }) => isNow);
  if (!now) return usual;
  const end = turnEnd(display, clock);
  const { runningUntil } = strings.displays.rules;
  return `${end ? runningUntil(now.label, end) : now.label} · ${usual}`;
};
