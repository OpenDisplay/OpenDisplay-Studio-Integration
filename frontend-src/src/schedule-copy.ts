import {
  hasFixedTime,
  isUsable,
  ruleName,
  ruleSentence,
  storableRule,
} from "./display-rules";
import {
  chosenLabel,
  durationText,
  intervalFor,
  intervalsOf,
  nameOf,
  scheduleFailure,
  scheduleOf,
  usesList,
} from "./display-schedules";
import { codeFrom, isSaveUnconfirmed, isUnanswered } from "./error-message";
import { timeOfDayText, type Clock } from "./moment-text";
import { startsText } from "./rule-triggers";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import type { Dashboard, ScheduledDisplay, StoredRule } from "./types";

/** What a copy of a schedule changes, in words. The backend decides what is in the way. */

/** What is wrong with a dashboard for each problem that the backend tells. */
const STATES = {
  dashboard_unknown: "deleted",
  dashboard_draft: "draft",
  dashboard_broken: "broken",
  display_size: "other_size",
  turn_too_short: "ready",
} as const;

/** Why a schedule cannot be copied, and where in it. */
export interface CopyProblem {
  code: keyof typeof STATES;
  place: "dashboard" | "list" | "rule";
  entryId?: string;
  ruleName?: string;
  dashboardId: string;
  dashboardName: string | null;
  /** Both only if the dashboard has another size. */
  pictureSize?: string;
  displaySize?: string;
  minutes?: number;
  minimumMinutes?: number;
}

export type CopiedSchedule = Pick<ScheduledDisplay, "schedule" | "rules">;

/** What is not simply copied. */
export interface CopyNote {
  code: keyof typeof strings.displays.copy.notes;
  /** Only if it is about a rule. Two rules can have the same name. */
  ruleId?: string;
  ruleName?: string | null;
  /** How many entries of the list are damaged. */
  count?: number;
}

/** What a copy would change. The IDs in `after` are those of the source. */
export interface CopyReview {
  before: CopiedSchedule | null;
  after: CopiedSchedule;
  problems: CopyProblem[];
  notes: CopyNote[];
  /** Stands for all this. The copy is refused once anything of it is another. */
  token: string;
}

/** Why a display cannot be chosen. The review knows about each dashboard. */
export const whyNotTo = (
  source: ScheduledDisplay,
  target: ScheduledDisplay
): string => {
  if (target.width === null) return strings.displays.sizeUnknown;
  const isSameSize =
    source.width === null ||
    (source.width === target.width && source.height === target.height);
  return isSameSize ? "" : strings.displays.copy.otherSize;
};

/** Changes with everything of both displays that a review tells. */
export const basisOf = (displays: ScheduledDisplay[]): string | undefined =>
  sortedJson(
    displays.map(({ name, schedule, rules }) => [
      name,
      schedule,
      rules.map((rule) => (isUsable(rule) ? storableRule(rule) : rule)),
    ])
  );

/** A line of a setting, and what it stands for. */
interface Line {
  text: string;
  value: unknown;
  /** Only for a rule: what starts it. */
  triggers?: unknown;
}

type Setting = [label: string, lines: Line[]];

type Named = Pick<Dashboard, "id" | "name">;

/** The usual dashboard, and the list even if it is only kept. */
const usualLines = (
  display: ScheduledDisplay,
  dashboards: Named[],
  language: string
): Line[] => {
  const { copy, list: text, noUsual, rules } = strings.displays;
  const { dashboardId, list = [] } = scheduleOf(display);
  // Only the backend says that one was deleted. It can be new here.
  const labelFor = (id: string): string =>
    nameOf(id, display, dashboards) ?? rules.runningDashboard;
  const count = text.count(list.length);
  const turns = list.map(({ dashboardId: id, minutes }) => {
    const time =
      minutes === null ? text.stays : durationText(minutes, language);
    return { text: `${labelFor(id)}: ${time}`, value: [id, minutes] };
  });
  if (usesList(display)) return [{ text: count, value: count }, ...turns];
  const usual = dashboardId === null ? noUsual : labelFor(dashboardId);
  const kept = `${count} · ${copy.notInUse}`;
  return [
    { text: usual, value: dashboardId },
    ...(turns.length > 0 ? [{ text: kept, value: kept }, ...turns] : []),
  ];
};

const ruleLine = (
  rule: StoredRule,
  display: ScheduledDisplay,
  dashboards: Named[],
  clock: Clock
): Line => {
  // Each display has IDs of its own. A new one is no change.
  const value = { ...rule, id: "" };
  if (!isUsable(rule)) return { text: ruleName(rule), value };
  const { copy, rules } = strings.displays;
  const { triggers, urgent, enabled } = rule;
  const parts = [
    ruleName(rule),
    ruleSentence(rule, display, dashboards, clock),
    startsText(triggers, display, clock),
    urgent ? rules.page.atOnce : "",
    enabled ? "" : copy.off,
  ];
  return { text: parts.filter(Boolean).join(" · "), value, triggers };
};

const settingsOf = (
  display: ScheduledDisplay,
  dashboards: Named[],
  clock: Clock
): Setting[] => {
  const { copy, rules: ruleText, ...text } = strings.displays;
  const { language } = clock;
  const { automatic, minimumMinutes, longestMinutes, quietHours } =
    scheduleOf(display);
  const { shortest, longest } = intervalsOf(display);
  // The one in effect counts too: another shortest interval can change the longest.
  const interval = (stored: number | null, inEffect: number): Line[] => {
    const time = durationText(inEffect, language);
    const words = stored === null ? text.byDefault(time) : time;
    return [{ text: words, value: [stored, inEffect] }];
  };
  const none = { text: copy.none, value: null };
  const hours = quietHours && [quietHours.from, quietHours.to];
  const quiet = hours?.map((time) => timeOfDayText(time, clock)).join(" – ");
  const rules = display.rules.map((rule) =>
    ruleLine(rule, display, dashboards, clock)
  );
  const isOn = { text: automatic ? copy.on : copy.off, value: automatic };
  return [
    [text.dashboard, usualLines(display, dashboards, language)],
    [text.automatic, [isOn]],
    [text.shortest, interval(minimumMinutes, shortest)],
    [text.longest, interval(longestMinutes, longest)],
    [text.quietHours, [quiet ? { text: quiet, value: hours } : none]],
    [ruleText.title, rules.length > 0 ? rules : [none]],
  ];
};

const isSame = (one: unknown, other: unknown): boolean =>
  sortedJson([one]) === sortedJson([other]);

/** The lines after a copy. One that reads as it does now but is another one says so. */
const linesAfter = (before: Line[], after: Line[]): string[] =>
  after.map(({ text, value, triggers }, place) => {
    const readsAlike = (other: Line): boolean => other.text === text;
    // The second of two that read alike belongs to the second one of now.
    const { length } = after.slice(0, place).filter(readsAlike);
    const old = before.filter(readsAlike).at(length);
    if (!old || isSame(old.value, value)) return text;
    const { startsOtherwise, differs } = strings.displays.copy;
    const why = isSame(old.triggers, triggers) ? differs : startsOtherwise;
    return `${text} · ${why}`;
  });

/** A setting that a copy changes. */
export interface CopyRow {
  label: string;
  before: string[];
  after: string[];
}

export const changedRows = (
  review: CopyReview,
  source: ScheduledDisplay,
  target: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): CopyRow[] => {
  // The displays can know a dashboard that is too new for the list of the panel.
  const known = [target, source].flatMap(({ dashboard }) =>
    dashboard?.name ? [{ id: dashboard.id, name: dashboard.name }] : []
  );
  const [old, next] = [review.before, review.after].map((copied) => {
    const { schedule = null, rules = [] } = copied ?? {};
    const display = { ...target, schedule, rules };
    return settingsOf(display, [...known, ...dashboards], clock);
  });
  const valuesOf = (lines: Line[]) => lines.map(({ value }) => value);
  return next.flatMap(([label, lines], place) => {
    const [, now] = old[place];
    if (isSame(valuesOf(now), valuesOf(lines))) return [];
    const before = now.map(({ text }) => text);
    return { label, before, after: linesAfter(now, lines) };
  });
};

/** Whether a copy is about times of the day in Home Assistant. */
export const hasTimes = ({ before, after }: CopyReview): boolean =>
  [before, after].some(
    (copied) => copied?.schedule?.quietHours || copied?.rules.some(hasFixedTime)
  );

/** What is about a rule names it. Another part of the schedule has no name. */
const aboutRule = (name: string | null | undefined, text: string): string => {
  const { about, unnamed } = strings.displays.rules;
  return about(name || unnamed, text);
};

/** What is in the way of a copy, each with its place. */
export const problemTexts = (
  { problems, after }: CopyReview,
  language: string
): string[] => {
  const { dashboard, list, copy } = strings.displays;
  const timeOf = (minutes = 0): string => durationText(minutes, language);
  return problems.map((problem) => {
    const { dashboardId: id, dashboardName: name } = problem;
    const { pictureSize, displaySize } = problem;
    const label = chosenLabel({ id, name, state: STATES[problem.code] });
    const what =
      pictureSize && displaySize
        ? `${label} · ${copy.sizes(pictureSize, displaySize)}`
        : label;
    if (problem.place === "dashboard") return `${dashboard}: ${what}`;
    if (problem.place === "rule") return aboutRule(problem.ruleName, what);
    const entries = after.schedule?.list ?? [];
    const place = entries.findIndex((entry) => entry.id === problem.entryId);
    const turn = copy.inList(what, place + 1);
    if (problem.code !== "turn_too_short") return turn;
    const { minutes, minimumMinutes } = problem;
    return list.page.tooShort(turn, timeOf(minutes), timeOf(minimumMinutes));
  });
};

/** Two buttons of one rule are one note. Two rules can have the same name. */
export const noteTexts = (
  { notes }: CopyReview,
  source: ScheduledDisplay,
  target: ScheduledDisplay
): string[] => {
  const texts = notes.map(({ code, ruleId, ruleName: name, count }) => {
    const note = strings.displays.copy.notes[code];
    const words =
      typeof note === "string" ? note : note(source.name, target.name);
    const text = count === undefined ? words : `${words}: ${count}`;
    const line = ruleId === undefined ? text : aboutRule(name, text);
    return [`${code} ${ruleId}`, line] as const;
  });
  return [...new Map(texts).values()];
};

/** The shortest interval that is short enough for each turn, if nothing else is in the way. */
export const intervalToAllow = (
  { problems }: CopyReview,
  target: ScheduledDisplay
): number | undefined => {
  // Another problem has no minutes.
  const least = Math.min(...problems.map(({ minutes = 0 }) => minutes));
  if (problems.length === 0 || least === 0) return undefined;
  return intervalFor(target, least);
};

export const reviewFailure = (
  error: unknown,
  { name }: ScheduledDisplay
): string => {
  const { about, rules } = strings.displays;
  if (isUnanswered(error)) return strings.photoPart.noAnswer;
  return codeFrom(error) === "no_schedule"
    ? about(name, rules.failures.no_normal_dashboard)
    : scheduleFailure(error);
};

/** What to say above the next review after a copy that did not work, or nothing. */
export const copyNews = (error: unknown): string => {
  const { unsure, changed } = strings.displays.copy;
  if (isUnanswered(error) || isSaveUnconfirmed(error)) return unsure;
  return codeFrom(error) === "schedule_changed" ? changed : "";
};
