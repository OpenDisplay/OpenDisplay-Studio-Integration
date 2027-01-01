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
import { hasMoveRule } from "./display-rules";
import { momentText, type Clock } from "./moment-text";
import { strings } from "./strings";
import type {
  Dashboard,
  ListEntry,
  ScheduledDisplay,
  SentListEntry,
} from "./types";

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

/** The entries in use whose turn is shorter than an interval, the shortest first. */
export const shorterTurns = (
  display: ScheduledDisplay,
  interval: number
): Array<ListEntry & { minutes: number }> =>
  activeEntries(display)
    .flatMap((entry) => {
      const { minutes } = entry;
      return minutes !== null && minutes < interval
        ? [{ ...entry, minutes }]
        : [];
    })
    .toSorted((one, other) => one.minutes - other.minutes);

/** The entries in use, none of them shorter than an interval. */
export const longerTurns = (
  display: ScheduledDisplay,
  interval: number
): ListEntry[] =>
  activeEntries(display).map(({ minutes, ...entry }) => ({
    ...entry,
    minutes: minutes === null ? null : Math.max(minutes, interval),
  }));

/** The entries that are not passed over. */
const shownOf = <Entry extends Pick<ListEntry, "dashboardId">>(
  list: Entry[],
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): Entry[] =>
  list.filter(
    ({ dashboardId: id }) =>
      describedDashboard(id, display, dashboards).state === "ready"
  );

/**
 * Whether a list cannot go on from a dashboard without a time, but could with a rule. If no other
 * dashboard can be shown, a rule would change nothing.
 */
export const lacksMove = (
  dashboardId: string,
  list: Array<Pick<ListEntry, "dashboardId">>,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): boolean => {
  const shown = shownOf(list, display, dashboards);
  const ids = new Set(shown.map((entry) => entry.dashboardId));
  return ids.has(dashboardId) && ids.size > 1 && !hasMoveRule(display);
};

const DAY = 24 * 60;

/**
 * How many pictures the turns of a list cost in a day, for a display that may run on a battery.
 * Nobody knows if an entry stays until a rule moves on, and nothing changes with one dashboard.
 */
export const picturesText = (
  list: SentListEntry[],
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  language: string
): string => {
  if (display.power === "external") return "";
  const shown = shownOf(list, display, dashboards);
  const changes = shown.filter(
    ({ dashboardId }, place) =>
      dashboardId !== shown[(place + 1) % shown.length].dashboardId
  ).length;
  const times = shown.flatMap(({ minutes }) => minutes ?? []);
  if (changes === 0 || times.length < shown.length) return "";
  const round = times.reduce((sum, minutes) => sum + minutes, 0);
  const perDay = (DAY * changes) / round;
  const { lessThanOne, aboutPictures } = strings.displays.list;
  if (perDay < 1) return lessThanOne;
  const count = Math.round(perDay);
  return aboutPictures(count, new Intl.NumberFormat(language).format(count));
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
