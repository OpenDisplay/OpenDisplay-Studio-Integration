import { entryLabel } from "./display-lists";
import {
  canShow,
  describedDashboard,
  durationText,
  intervalFor,
  intervalsOf,
  scheduleOf,
  usesList,
  withShortest,
  type Choice,
} from "./display-schedules";
import { isWholeIn } from "./rule-end";
import { strings } from "./strings";
import type {
  Dashboard,
  ListEntry,
  MinuteRange,
  ScheduleChange,
  ScheduledDisplay,
  SentListEntry,
  UsualDashboard,
} from "./types";

/**
 * A list of dashboards while the user makes or edits it, with what is wrong with it. These are
 * pure functions.
 */

const TURN_UNITS = ["minutes", "hours", "stays"] as const;
export type TurnUnit = (typeof TURN_UNITS)[number];

export interface DraftRow {
  /** Stays the same while the page is open, wherever the row goes. */
  key: string;
  /** The entry that it was made from. */
  entryId?: string;
  dashboardId: string;
  /** The number as it is typed. It stays there while the row has no time. */
  amount: string;
  unit: TurnUnit;
}

export interface ListDraft {
  rows: DraftRow[];
  /** The rows before the user changed something. Those of a stored list have an entry. */
  first: DraftRow[];
  /** The dashboard that was usual then. Without one the list was in use, or nothing. */
  usual: string | null;
  /** The shortest interval that the user allowed for a turn, and the one that there was then. */
  allowed?: { minutes: number; insteadOf: number };
}

const HOUR = 60;
/** What the backend takes: up to 7 days, and 2 to 20 entries. */
const TURN_MINUTES: MinuteRange = [1, 7 * 24 * HOUR];
export const LIST_LENGTH = [2, 20] as const;
/** What a row begins with, unless the display may only be updated less often. */
const FIRST_MINUTES = 30;

const toldList = (display: ScheduledDisplay): ListEntry[] =>
  scheduleOf(display).list ?? [];

const timeOf = (minutes: number): Pick<DraftRow, "amount" | "unit"> =>
  minutes % HOUR === 0
    ? { amount: String(minutes / HOUR), unit: "hours" }
    : { amount: String(minutes), unit: "minutes" };

const rowOf = ({ id, dashboardId, minutes }: ListEntry): DraftRow => {
  const time = timeOf(minutes ?? FIRST_MINUTES);
  const unit = minutes === null ? "stays" : time.unit;
  return { key: id, entryId: id, dashboardId, amount: time.amount, unit };
};

export const draftOf = (
  entries: ListEntry[],
  usual: string | null = null
): ListDraft => {
  const rows = entries.map(rowOf);
  return { rows, first: rows, usual };
};

const newRow = (
  key: string,
  dashboardId: string,
  display: ScheduledDisplay
): DraftRow => {
  const minutes = Math.max(FIRST_MINUTES, intervalsOf(display).shortest);
  return { key, dashboardId, ...timeOf(minutes) };
};

const fittingIds = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): string[] =>
  dashboards.filter((one) => canShow(display, one)).map(({ id }) => id);

/** A list that is not stored yet. It begins with the usual dashboard, if that can be shown. */
export const newDraft = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): ListDraft => {
  const fitting = fittingIds(display, dashboards);
  const usual = scheduleOf(display).dashboardId;
  const id = fitting.find((one) => one === usual) ?? fitting.at(0);
  const rows = id === undefined ? [] : [newRow("first", id, display)];
  return { rows, first: rows, usual };
};

/** The list as it is stored, whether it is in use or not, or a new one. */
export const firstDraft = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): ListDraft => {
  const { list, dashboardId } = scheduleOf(display);
  return list?.length
    ? draftOf(list, dashboardId)
    : newDraft(display, dashboards);
};

/** One more row at the end, with a dashboard that is not in the list yet if there is one. */
export const added = (
  draft: ListDraft,
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  key: string
): ListDraft => {
  const fitting = fittingIds(display, dashboards);
  const used = new Set(draft.rows.map(({ dashboardId }) => dashboardId));
  const id = fitting.find((one) => !used.has(one)) ?? fitting.at(0);
  if (id === undefined || isFull(draft)) return draft;
  return { ...draft, rows: [...draft.rows, newRow(key, id, display)] };
};

export const withRow = (
  draft: ListDraft,
  key: string,
  change: Partial<Pick<DraftRow, "dashboardId" | "amount" | "unit">>
): ListDraft => ({
  ...draft,
  rows: draft.rows.map((row) =>
    row.key === key ? { ...row, ...change } : row
  ),
});

export const removed = (draft: ListDraft, key: string): ListDraft => ({
  ...draft,
  rows: draft.rows.filter((row) => row.key !== key),
});

/** The row one place further up (-1) or down (1). */
export const moved = (draft: ListDraft, key: string, by: -1 | 1): ListDraft => {
  const place = draft.rows.findIndex((row) => row.key === key);
  const target = place + by;
  if (place < 0 || !draft.rows[target]) return draft;
  const others = draft.rows.toSpliced(place, 1);
  return { ...draft, rows: others.toSpliced(target, 0, draft.rows[place]) };
};

export const isFull = ({ rows }: ListDraft): boolean =>
  rows.length >= LIST_LENGTH[1];

const amountsOf = (unit: TurnUnit): MinuteRange => {
  const [first, last] = TURN_MINUTES;
  return unit === "hours" ? [first, last / HOUR] : [first, last];
};

/** How long a dashboard is shown. Null if it stays, and nothing while the number is wrong. */
const minutesOf = ({ amount, unit }: DraftRow): number | null | undefined => {
  if (unit === "stays") return null;
  if (!isWholeIn(amount, amountsOf(unit))) return undefined;
  return Number(amount) * (unit === "hours" ? HOUR : 1);
};

const shortestTurn = ({ rows }: ListDraft): number =>
  Math.min(...rows.flatMap((row) => minutesOf(row) ?? []));

/** The user allows a shorter interval. It is stored with the list. */
export const allowing = (
  draft: ListDraft,
  display: ScheduledDisplay,
  minutes: number
): ListDraft => {
  const { shortest } = intervalsOf(display);
  return { ...draft, allowed: { minutes, insteadOf: shortest } };
};

/**
 * The shortest interval that is stored with the list, if it changes. It does only while a turn
 * needs it, or while a number is typed, and not once somebody else stored another one.
 */
export const newInterval = (
  { rows, allowed }: ListDraft,
  display: ScheduledDisplay
): number | undefined => {
  const { shortest } = intervalsOf(display);
  if (allowed?.insteadOf !== shortest) return undefined;
  const isNeeded = rows.some((row) => {
    const minutes = minutesOf(row);
    return minutes === undefined || (minutes !== null && minutes < shortest);
  });
  return isNeeded ? allowed.minutes : undefined;
};

/** Forgets what the user allowed once it is over, so that it never counts for another turn. */
export const withoutOldInterval = (
  draft: ListDraft,
  display: ScheduledDisplay
): ListDraft =>
  draft.allowed && newInterval(draft, display) === undefined
    ? { ...draft, allowed: undefined }
    : draft;

/** The display with the shortest interval that saving gives it. */
export const asSaved = (
  draft: ListDraft,
  display: ScheduledDisplay
): ScheduledDisplay => {
  const minutes = newInterval(draft, display);
  return minutes === undefined ? display : withShortest(display, minutes);
};

const meaningOf = (rows: DraftRow[]): string =>
  JSON.stringify(
    rows.map((row) => {
      const minutes = minutesOf(row);
      const time = minutes === undefined ? [row.amount, row.unit] : minutes;
      return [row.entryId ?? null, row.dashboardId, time];
    })
  );

const isSame = (one: DraftRow[], other: DraftRow[]): boolean =>
  meaningOf(one) === meaningOf(other);

const toldRows = (display: ScheduledDisplay): DraftRow[] =>
  toldList(display).map(rowOf);

/** The list as it was stored when the user began. A new one has none of these rows. */
const storedRows = ({ first }: ListDraft): DraftRow[] =>
  first.filter(({ entryId }) => entryId !== undefined);

export const isNew = (draft: ListDraft): boolean =>
  storedRows(draft).length === 0;

export const isEdited = (
  draft: ListDraft,
  display: ScheduledDisplay
): boolean =>
  !isSame(draft.rows, draft.first) || newInterval(draft, display) !== undefined;

/** Whether saving takes the place of something that somebody else changed meanwhile. */
export const replacesChange = (
  draft: ListDraft,
  display: ScheduledDisplay
): boolean => {
  const { dashboardId } = scheduleOf(display);
  if (dashboardId !== null && dashboardId !== draft.usual) return true;
  const told = toldRows(display);
  return !isSame(storedRows(draft), told) && !isSame(draft.rows, told);
};

/** Whether saving changes something: the list, its interval, or that it is in use at all. */
export const hasNews = (draft: ListDraft, display: ScheduledDisplay): boolean =>
  !usesList(display) ||
  !isSame(draft.rows, toldRows(display)) ||
  newInterval(draft, display) !== undefined;

/** What is told now takes the place of what the user did not change. */
export const withNews = (
  draft: ListDraft,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): ListDraft => {
  const isListLost = !isNew(draft) && toldList(display).length === 0;
  const isOld =
    scheduleOf(display).dashboardId !== draft.usual ||
    !isSame(storedRows(draft), toldRows(display));
  if (!isOld || isListLost || isEdited(draft, display)) return draft;
  return firstDraft(display, dashboards);
};

/**
 * After the list was stored, with the IDs that it got. `keys` are those of the rows as they were
 * sent, because the user may have changed them since.
 */
export const withStored = (
  draft: ListDraft,
  told: ListEntry[],
  keys: string[]
): ListDraft => {
  const ids = new Map(keys.map((key, place) => [key, told[place]?.id]));
  const rows = draft.rows.map((row) => ({
    ...row,
    entryId: ids.get(row.key) ?? row.entryId,
  }));
  return { ...draftOf(told), rows };
};

/** The entry of the display that a row still is: with another dashboard it is a new one. */
const entryOf = (
  { entryId, dashboardId }: DraftRow,
  display: ScheduledDisplay
): ListEntry | undefined =>
  toldList(display).find(
    (entry) => entry.id === entryId && entry.dashboardId === dashboardId
  );

const sentEntry = (
  row: DraftRow,
  display: ScheduledDisplay
): SentListEntry | undefined => {
  const minutes = minutesOf(row);
  if (minutes === undefined) return undefined;
  const id = entryOf(row, display)?.id;
  return { ...(id && { id }), dashboardId: row.dashboardId, minutes };
};

/** The list as it is stored, with the ID of each entry that stays. None while a time is wrong. */
export const sentList = (
  { rows }: ListDraft,
  display: ScheduledDisplay
): SentListEntry[] | undefined => {
  const list = rows.flatMap((row) => sentEntry(row, display) ?? []);
  return list.length === rows.length ? list : undefined;
};

/** What is sent to store the list, in one command. */
export type ListChanges = Pick<ScheduleChange, "minimumMinutes"> & {
  list: SentListEntry[];
  dashboardId: null;
};

export const changesOf = (
  draft: ListDraft,
  display: ScheduledDisplay
): ListChanges | undefined => {
  const list = sentList(draft, display);
  if (!list) return undefined;
  const minimumMinutes = newInterval(draft, display);
  return {
    list,
    // Somebody may just have chosen a single dashboard, so it always says that the list is used.
    dashboardId: null,
    ...(minimumMinutes !== undefined && { minimumMinutes }),
  };
};

export const isAnyNew = (list: SentListEntry[] = []): boolean =>
  list.some(({ id }) => id === undefined);

/** Why the list as a whole cannot be stored. */
export const listProblem = ({ rows }: ListDraft): string => {
  const [fewest, most] = LIST_LENGTH;
  const { tooFew, tooMany } = strings.displays.list.page;
  if (rows.length < fewest) return tooFew;
  return rows.length > most ? tooMany : "";
};

const dashboardProblem = (
  id: string,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): string => {
  const { failures, list } = strings.displays;
  const texts: Record<UsualDashboard["state"], string> = {
    ready: "",
    deleted: list.page.missing,
    draft: failures.dashboard_draft,
    broken: failures.dashboard_broken,
    other_size: failures.display_size,
  };
  return texts[describedDashboard(id, display, dashboards).state];
};

const timeProblem = (
  row: DraftRow,
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  language: string
): string => {
  const minutes = minutesOf(row);
  if (minutes === null) return "";
  const { wrongAmount, tooShort } = strings.displays.list.page;
  if (minutes === undefined) {
    const format = new Intl.NumberFormat(language);
    const [first, last] = amountsOf(row.unit);
    return wrongAmount(format.format(first), format.format(last));
  }
  const { shortest } = intervalsOf(display);
  if (minutes >= shortest) return "";
  return tooShort(
    entryLabel(row.dashboardId, display, dashboards),
    durationText(minutes, language),
    durationText(shortest, language)
  );
};

/** What is wrong with each part of a row. */
export interface RowProblems {
  dashboard: string;
  time: string;
}

/** Why a row cannot be stored. An entry that is there already may be one that is passed over. */
export const rowProblems = (
  row: DraftRow,
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  language: string
): RowProblems => ({
  dashboard: entryOf(row, display)
    ? ""
    : dashboardProblem(row.dashboardId, display, dashboards),
  time: timeProblem(row, display, dashboards, language),
});

/** What solves that a turn is too short. */
export interface Answers {
  /** A shortest interval that is short enough for all rows, if one can be chosen. */
  interval?: number;
  /** The shortest time that this row can have, and what makes it that. */
  minutes: number;
  row: Pick<DraftRow, "amount" | "unit">;
}

export const answersTo = (
  draft: ListDraft,
  key: string,
  display: ScheduledDisplay
): Answers | undefined => {
  const row = draft.rows.find((one) => one.key === key);
  const { shortest: minutes } = intervalsOf(display);
  if (!row || (minutesOf(row) ?? minutes) >= minutes) return undefined;
  const interval = intervalFor(display, shortestTurn(draft));
  return { interval, minutes, row: timeOf(minutes) };
};

/** Whether a row is an entry that the list can keep, but that is not shown. */
export const isPassedOver = (
  row: DraftRow,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): boolean =>
  entryOf(row, display) !== undefined &&
  describedDashboard(row.dashboardId, display, dashboards).state !== "ready";

/** What a row can show: all that fit, and the one that it has. */
export const rowChoices = (
  { dashboardId }: DraftRow,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): Array<Choice<string>> => {
  const fitting = dashboards
    .filter((one) => canShow(display, one))
    .map(({ id, name }) => ({ value: id, label: name }));
  if (fitting.some(({ value }) => value === dashboardId)) return fitting;
  const label = entryLabel(dashboardId, display, dashboards);
  return [{ value: dashboardId, label }, ...fitting];
};

/**
 * The units that a row can have. Without a time it stays until a rule moves on. The panel cannot
 * make such a rule, so only an entry that has none already offers that.
 */
export const unitsOf = (
  { entryId }: DraftRow,
  draft: ListDraft
): readonly TurnUnit[] => {
  const entry = storedRows(draft).find((row) => row.entryId === entryId);
  return TURN_UNITS.filter((unit) => unit !== "stays" || entry?.unit === unit);
};
