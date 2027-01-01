import { hasSizeOf } from "./display-choice";
import { codeFrom, isUnanswered, messageFrom } from "./error-message";
import { momentText, type Clock } from "./moment-text";
import { isMessage } from "./short-messages";
import { strings } from "./strings";
import type {
  Dashboard,
  DisplaySchedule,
  MinuteRange,
  ListEntry,
  ScheduleChange,
  ScheduledDisplay,
  ScheduleErrorCode,
  UsualDashboard,
  WaitingReason,
} from "./types";

/**
 * What a display shows by itself, and how to say it. These are pure functions. The backend
 * decides when a display is updated; the panel only shows and changes the settings.
 */

/** How a display is as long as the user decided nothing for it. */
export const NO_SCHEDULE: DisplaySchedule = {
  dashboardId: null,
  automatic: false,
  minimumMinutes: null,
  longestMinutes: null,
  quietHours: null,
};

const HOUR = 60;
const DAY = 24 * HOUR;
/** What is offered, in minutes, as far as the backend takes it. */
const SHORTEST_CHOICES = [1, 2, 5, 10, 15, 20, 30, 45].concat(
  [1, 2, 3, 4, 6, 8, 12, 24].map((hours) => hours * HOUR)
);
const LONGEST_CHOICES = [5, 10, 15, 20, 30, 45].concat(
  [1, 2, 3, 4, 6, 8, 12].map((hours) => hours * HOUR),
  [1, 2, 3, 4, 5, 6, 7].map((days) => days * DAY)
);

export const scheduleOf = ({ schedule }: ScheduledDisplay): DisplaySchedule =>
  schedule ?? NO_SCHEDULE;

/** The entries that take turns. A list beside a usual dashboard is only kept. */
export const activeEntries = (display: ScheduledDisplay): ListEntry[] => {
  const { dashboardId, list = [] } = scheduleOf(display);
  return dashboardId === null ? list : [];
};

export const usesList = (display: ScheduledDisplay): boolean =>
  activeEntries(display).length > 0;

/** Whether a display shows something by itself, one dashboard or several in turn. */
export const hasUsual = (display: ScheduledDisplay): boolean =>
  scheduleOf(display).dashboardId !== null || usesList(display);

export const isInList = (
  display: ScheduledDisplay,
  dashboardId: string
): boolean =>
  activeEntries(display).some((entry) => entry.dashboardId === dashboardId);

/** The intervals that apply, whether the user chose them or not. */
export const intervalsOf = (
  display: ScheduledDisplay
): { shortest: number; longest: number } => {
  const { minimumMinutes, longestMinutes } = scheduleOf(display);
  const shortest = minimumMinutes ?? display.defaults.minimumMinutes;
  const longest = longestMinutes ?? display.defaults.longestMinutes;
  return { shortest, longest: Math.max(shortest, longest) };
};

/** Whether a battery may have to give more pictures than it should. */
export const isHardOnBattery = (display: ScheduledDisplay): boolean =>
  display.power !== "external" &&
  intervalsOf(display).shortest < display.limits.batteryMinutes;

/** Why the shortest interval costs a battery more than it should, or nothing. */
export const batteryWarning = (
  display: ScheduledDisplay,
  language: string
): string => {
  if (!isHardOnBattery(display)) return "";
  const { power, limits } = display;
  const { batteryWarning: known, maybeBatteryWarning } = strings.displays;
  const textFor = power === "battery" ? known : maybeBatteryWarning;
  return textFor(durationText(limits.batteryMinutes, language));
};

/**
 * What to store for a change of the user, so that the settings fit together:
 * the first dashboard or list turns the updates on, but not one that replaces another, and
 * the longest interval is never the shorter one. The backend starts from the defaults if it
 * cannot use what is stored.
 */
export const changesToStore = (
  display: ScheduledDisplay,
  change: ScheduleChange
): ScheduleChange => {
  const before = scheduleOf(display);
  const changes = { ...change };
  if ((change.dashboardId || change.list) && !hasUsual(display)) {
    changes.automatic = true;
  }
  const { minimumMinutes } = change;
  if (minimumMinutes !== undefined && before.longestMinutes !== null) {
    const shortest = minimumMinutes ?? display.defaults.minimumMinutes;
    if (before.longestMinutes < shortest) changes.longestMinutes = shortest;
  }
  return changes;
};

/** A display as it is once another shortest interval is stored. */
export const withShortest = (
  display: ScheduledDisplay,
  minimumMinutes: number | null
): ScheduledDisplay => {
  const before = scheduleOf(display);
  const { longestMinutes = before.longestMinutes } = changesToStore(display, {
    minimumMinutes,
  });
  return {
    ...display,
    schedule: { ...before, minimumMinutes, longestMinutes },
  };
};

export type TimeUnit = "minute" | "hour" | "day" | "week";

const UNITS: Array<{ unit: TimeUnit; minutes: number }> = [
  { unit: "day", minutes: DAY },
  { unit: "hour", minutes: HOUR },
];

export const unitText = (
  count: number,
  unit: TimeUnit,
  language: string
): string =>
  new Intl.NumberFormat(language, {
    style: "unit",
    unit,
    unitDisplay: "long",
  }).format(count);

/** A number of minutes in the largest unit that it fills, such as "2 hours". */
export const durationText = (minutes: number, language: string): string => {
  const larger = UNITS.find((one) => minutes % one.minutes === 0);
  const { unit, minutes: size } = larger ?? { unit: "minute", minutes: 1 };
  return unitText(minutes / size, unit, language);
};

export interface Choice<Value> {
  value: Value;
  label: string;
}

/** What can be chosen within the limits, and the value that is set. */
const onOffer = (
  offered: number[],
  [first, last]: MinuteRange,
  chosen: number | null
): number[] => {
  const values = new Set(
    offered.filter((minutes) => minutes >= first && minutes <= last)
  );
  if (chosen !== null) values.add(chosen);
  return [...values].toSorted((one, other) => one - other);
};

/** The longest shortest interval on offer that is no longer than a turn, if there is one. */
export const intervalFor = (
  display: ScheduledDisplay,
  minutes: number
): number | undefined =>
  onOffer(
    SHORTEST_CHOICES,
    display.limits.minimumMinutes,
    scheduleOf(display).minimumMinutes
  ).findLast((choice) => choice <= minutes);

/** The default comes first; `null` stands for it. A value that is set is always there. */
const intervalChoices = (
  offered: number[],
  limits: MinuteRange,
  chosen: number | null,
  byDefault: number,
  language: string
): Array<Choice<number | null>> => {
  const label = strings.displays.byDefault(durationText(byDefault, language));
  return [
    { value: null, label },
    ...onOffer(offered, limits, chosen).map((value) => ({
      value,
      label: durationText(value, language),
    })),
  ];
};

export const shortestChoices = (
  display: ScheduledDisplay,
  language: string
): Array<Choice<number | null>> =>
  intervalChoices(
    SHORTEST_CHOICES,
    display.limits.minimumMinutes,
    scheduleOf(display).minimumMinutes,
    display.defaults.minimumMinutes,
    language
  );

/** Only those that are not below the shortest interval. */
export const longestChoices = (
  display: ScheduledDisplay,
  language: string
): Array<Choice<number | null>> => {
  const { shortest } = intervalsOf(display);
  const [first, last] = display.limits.longestMinutes;
  return intervalChoices(
    LONGEST_CHOICES,
    [Math.max(first, shortest), last],
    scheduleOf(display).longestMinutes,
    Math.max(shortest, display.defaults.longestMinutes),
    language
  );
};

export const labelOf = (name: string | null): string =>
  name || strings.gallery.broken.unnamed;

export const isOver = (moment: string | undefined, { now }: Clock): boolean =>
  Date.parse(moment ?? "") <= now.getTime();

/** The name of a dashboard, if the panel knows it. The list can be older than a rule. */
export const nameOf = (
  dashboardId: string,
  { dashboard }: ScheduledDisplay,
  dashboards: Array<Pick<Dashboard, "id" | "name">>
): string | undefined => {
  if (isMessage(dashboardId)) return strings.displays.message.name;
  // This is newer if it was renamed in another browser.
  if (dashboard?.id === dashboardId && dashboard.name) return dashboard.name;
  const known = dashboards.find(({ id }) => id === dashboardId);
  return known && labelOf(known.name);
};

/** The dashboard of now that another one is shown instead of. */
const otherDashboard = (
  { dashboard }: ScheduledDisplay,
  newId: string
): string | undefined =>
  dashboard && dashboard.id !== newId && dashboard.state !== "deleted"
    ? labelOf(dashboard.name)
    : undefined;

/** As the backend decides: the display a dashboard is made for always fits. */
export const fits = (
  { display }: Dashboard,
  { deviceId, width, height }: ScheduledDisplay
): boolean => {
  if (display.deviceId === deviceId) return true;
  if (width === null || height === null) return false;
  return hasSizeOf(display, { width, height });
};

/** How to say what another dashboard takes the place of. A list is kept then. */
interface ReplacedTexts {
  replaces: (display: string, name: string) => string;
  replacesList: (display: string, count: number) => string;
}

/** What another dashboard would take the place of. Empty if of nothing. */
export const replacedText = (
  display: ScheduledDisplay,
  newId: string,
  { replaces, replacesList }: ReplacedTexts
): string => {
  const entries = activeEntries(display);
  if (isInList(display, newId)) return "";
  if (entries.length > 0) return replacesList(display.name, entries.length);
  const name = otherDashboard(display, newId);
  return name ? replaces(display.name, name) : "";
};

export const canShow = (
  display: ScheduledDisplay,
  dashboard: Dashboard
): boolean => dashboard.status === "ready" && fits(dashboard, display);

/** A dashboard with what is wrong with it. The backend knows best, but tells only one. */
export const describedDashboard = (
  id: string,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): UsualDashboard => {
  if (display.dashboard?.id === id) return display.dashboard;
  const known = dashboards.find((dashboard) => dashboard.id === id);
  if (!known) return { id, name: null, state: "deleted" };
  const { name, status } = known;
  if (status !== "ready") return { id, name, state: "draft" };
  const isOtherSize = display.width !== null && !fits(known, display);
  return { id, name, state: isOtherSize ? "other_size" : "ready" };
};

/** How many different dashboards can take turns. With fewer than two, no other one follows. */
export const shownInTurn = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): number => {
  const ids = activeEntries(display).map(({ dashboardId }) => dashboardId);
  const isShown = (id: string): boolean =>
    describedDashboard(id, display, dashboards).state === "ready";
  return new Set(ids.filter(isShown)).size;
};

const usualOf = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): UsualDashboard | null => {
  const { dashboardId } = scheduleOf(display);
  return dashboardId === null
    ? null
    : describedDashboard(dashboardId, display, dashboards);
};

/** The one that is chosen, with what is wrong with it. */
export const chosenLabel = ({ name, state }: UsualDashboard): string => {
  const { deleted, draft, broken, otherSize } = strings.displays;
  const known = labelOf(name);
  const labels: Record<UsualDashboard["state"], string> = {
    ready: known,
    draft: draft(known),
    broken: broken(known),
    other_size: otherSize(known),
    deleted,
  };
  return labels[state];
};

/** The usual dashboard in a few words, how long its list is, or that there is none. */
export const usualLabel = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): string => {
  const { length } = activeEntries(display);
  if (length > 0) return strings.displays.list.count(length);
  const usual = usualOf(display, dashboards);
  return usual ? chosenLabel(usual) : strings.displays.noUsual;
};

/** The dashboards that the display can show, and the one it has. */
export const dashboardChoices = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): Array<Choice<string>> => {
  const usual = usualOf(display, dashboards);
  const choices = dashboards
    .filter(
      (dashboard) => dashboard.id !== usual?.id && canShow(display, dashboard)
    )
    .map(({ id, name }) => ({ value: id, label: name }));
  if (!usual) return choices;
  return [{ value: usual.id, label: chosenLabel(usual) }, ...choices];
};

/** Why there is no dashboard to choose, or not every one that there is. */
export const choicesHelp = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): string => {
  if (display.width === null) return strings.displays.sizeUnknown;
  const isAnyThere = dashboards.some((one) => canShow(display, one));
  return isAnyThere ? "" : strings.displays.noneFits;
};

/** What the running rule or message shows, and its end. Nothing once that is over. */
const runningOn = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): { name?: string; end: string } | undefined => {
  const { running } = display;
  if (!running || isOver(running.endsAt, clock)) return undefined;
  const name =
    running.kind === "message"
      ? strings.displays.message.name
      : nameOf(running.dashboardId, display, dashboards);
  return { name, end: momentText(running.endsAt, clock) };
};

/** What the running rule or message shows, and until when. Empty if none runs. */
export const runningText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string => {
  const rule = runningOn(display, dashboards, clock);
  if (!rule) return "";
  const { runningDashboard, runningUntil } = strings.displays.rules;
  const { name = runningDashboard, end } = rule;
  return end ? runningUntil(name, end) : name;
};

/**
 * The same as a sentence, wherever something else may be on the display. It does not say what
 * comes next there, because that depends on everything that waits. A message is told only
 * if its picture surely got there last: it does not come back over one that a person sent.
 */
export const ruleText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string => {
  const { running, pending, lastDashboardId } = display;
  const shown = runningOn(display, dashboards, clock);
  if (!shown) return "";
  const { message, rules } = strings.displays;
  if (running?.kind !== "message") {
    return rules.runs(shown.name ?? "", shown.end);
  }
  return isMessage(lastDashboardId) && !isMessage(pending?.dashboardId)
    ? message.isShown(shown.end)
    : "";
};

/** Reasons that end at a time that nobody knows, or that is told elsewhere. */
const WITHOUT_TIME = new Set<WaitingReason>([
  "uploading",
  "queued_picture",
  "paused",
]);

/** Reasons that only the user can end. They are still there after a pause. */
const NEEDS_USER = new Set<WaitingReason>([
  "display_size",
  "dashboard_missing",
  "dashboard_draft",
  "dashboard_broken",
]);

const reasonText = (reason: WaitingReason, shortest: string): string => {
  const texts = strings.displays.waiting;
  if (reason === "minimum_interval") return texts.minimum_interval(shortest);
  // A newer backend may know another reason.
  return Object.hasOwn(texts, reason) ? texts[reason] : texts.unknown;
};

/** Nothing goes out by itself before the end of a pause, whatever else it waits for. */
const nextAfterPause = (display: ScheduledDisplay): string | undefined => {
  const { pending } = display;
  if (!pending && !scheduleOf(display).automatic) return undefined;
  const { paused } = strings.displays.waiting;
  return pending && NEEDS_USER.has(pending.reason)
    ? `${paused} ${reasonText(pending.reason, "")}`
    : paused;
};

const updateText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string | undefined => {
  const { pending } = display;
  const { dashboardId, automatic } = scheduleOf(display);
  const { whenNeeded, whenNeededInTurn } = strings.displays;
  const canTurn = shownInTurn(display, dashboards) > 1;
  const textFor = canTurn ? whenNeededInTurn : whenNeeded;
  const { shortest, longest } = intervalsOf(display);
  if (!pending) {
    return automatic
      ? textFor(durationText(longest, clock.language))
      : undefined;
  }
  const { waiting } = strings.displays;
  const time = WITHOUT_TIME.has(pending.reason)
    ? ""
    : momentText(pending.sendAt, clock);
  // An automation can ask for another dashboard than the usual one.
  const other =
    pending.dashboardId === (dashboardId ?? display.dashboard?.id)
      ? undefined
      : dashboards.find(({ id }) => id === pending.dashboardId)?.name;
  const isForMessage =
    isMessage(pending.dashboardId) && !isOver(display.running?.endsAt, clock);
  return [
    ...(time ? [waiting.at(time)] : []),
    ...(other ? [waiting.other(other)] : []),
    ...(isForMessage ? [strings.displays.message.isWaiting] : []),
    reasonText(pending.reason, durationText(shortest, clock.language)),
  ].join(" ");
};

/** When the display is updated next, or what it waits for and why, and what runs. */
export const nextUpdateText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string | undefined => {
  if (display.pause) return nextAfterPause(display);
  const update = updateText(display, dashboards, clock);
  const rule = ruleText(display, dashboards, clock);
  return update && rule ? `${update} ${rule}` : update;
};

/**
 * The usual dashboard, if the next update brings it back after another one was sent. Not once
 * it is back, and not while a rule shows another one. With a list it is the one of now, but by
 * then it can be the turn of another one.
 */
export const returningDashboard = (
  display: ScheduledDisplay,
  sentId: string
): string | undefined => {
  const { dashboard, lastDashboardId, running } = display;
  if (running) return undefined;
  const isBack = dashboard?.id === lastDashboardId;
  if (dashboard?.state !== "ready" || isBack) return undefined;
  return scheduleOf(display).automatic
    ? otherDashboard(display, sentId)
    : undefined;
};

export const isKeptWith = (
  display: ScheduledDisplay,
  dashboardId: string
): boolean => {
  const schedule = scheduleOf(display);
  const isShown =
    schedule.dashboardId === dashboardId || isInList(display, dashboardId);
  return schedule.automatic && isShown;
};

/** What keeps a display up to date with a dashboard. One of its list must not stop the list. */
export const changesToKeep = (
  display: ScheduledDisplay | undefined,
  dashboardId: string
): ScheduleChange =>
  display && isInList(display, dashboardId)
    ? { automatic: true }
    : { dashboardId, automatic: true };

const isKnownCode = (code: string): code is ScheduleErrorCode =>
  Object.hasOwn(strings.displays.failures, code);

/** Why a change was not stored, or that nobody knows. */
export const scheduleFailure = (error: unknown): string => {
  const { failures, noAnswer, changeFailed } = strings.displays;
  if (isUnanswered(error)) return noAnswer;
  const code = codeFrom(error) ?? "";
  return isKnownCode(code) ? failures[code] : messageFrom(error, changeFailed);
};
