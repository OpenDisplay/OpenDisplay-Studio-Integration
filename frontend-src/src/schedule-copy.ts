import { entryLabel } from "./display-lists";
import { isUsable, ruleName, ruleSentence } from "./display-rules";
import {
  chosenLabel,
  durationText,
  intervalFor,
  intervalsOf,
  scheduleFailure,
  scheduleOf,
  usesList,
  usualLabel,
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
  pictureSize?: string;
  minutes?: number;
  minimumMinutes?: number;
}

export type CopiedSchedule = Pick<ScheduledDisplay, "schedule" | "rules">;

/** What a copy would change. The IDs in `after` are those of the source. */
export interface CopyReview {
  before: CopiedSchedule | null;
  after: CopiedSchedule;
  problems: CopyProblem[];
  notes: Array<{
    code: keyof typeof strings.displays.copy.notes;
    ruleName?: string | null;
  }>;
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

/** Each display has its own. A new one is no change. */
const withoutIds = (entries: object[]): object[] =>
  entries.map((entry) => ({ ...entry, id: "" }));

/** A setting: its name, what tells it apart from another one, and how it reads. */
type Setting = [label: string, value: unknown, lines: string[]];

const settingsOf = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): Setting[] => {
  const { copy, list: listText, rules: ruleText, ...text } = strings.displays;
  const { defaults, rules } = display;
  const schedule = scheduleOf(display);
  const { list = [], minimumMinutes: shortest } = schedule;
  const { automatic, longestMinutes: longest, quietHours } = schedule;
  const timeOf = (minutes: number): string =>
    durationText(minutes, clock.language);
  const interval = (minutes: number | null, byDefault: number): string =>
    minutes === null ? text.byDefault(timeOf(byDefault)) : timeOf(minutes);
  const turns = list.map(({ dashboardId, minutes }) => {
    const time = minutes === null ? listText.stays : timeOf(minutes);
    return `${entryLabel(dashboardId, display, dashboards)}: ${time}`;
  });
  const kept = turns.length > 0 ? [listText.kept(turns.length)] : [];
  const usual = usualLabel(display, dashboards);
  const quiet = quietHours
    ? [quietHours.from, quietHours.to].map((time) => timeOfDayText(time, clock))
    : [copy.none];
  const ruleLine = (rule: StoredRule): string => {
    if (!isUsable(rule)) return ruleName(rule);
    const parts = [
      ruleName(rule),
      ruleSentence(rule, display, dashboards, clock),
      startsText(rule.triggers, display, clock),
      rule.urgent ? ruleText.page.atOnce : "",
      rule.enabled ? "" : copy.off,
    ];
    return parts.filter(Boolean).join(" · ");
  };
  const defaultLongest = intervalsOf(display).longest;
  const usualLines = [usual, ...(usesList(display) ? turns : kept)];
  const ruleLines = rules.length > 0 ? rules.map(ruleLine) : [copy.none];
  return [
    [text.dashboard, [schedule.dashboardId, withoutIds(list)], usualLines],
    [text.automatic, automatic, [automatic ? copy.on : copy.off]],
    [text.shortest, shortest, [interval(shortest, defaults.minimumMinutes)]],
    [text.longest, longest, [interval(longest, defaultLongest)]],
    [text.quietHours, quietHours, [quiet.join(" – ")]],
    [ruleText.title, withoutIds(rules), ruleLines],
  ];
};

export interface CopyRow {
  label: string;
  before: string[];
  after: string[];
}

/** What a copy changes. New IDs of the same turns and rules are no change. */
export const changedRows = (
  review: CopyReview,
  target: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): CopyRow[] => {
  const [old, next] = [review.before, review.after].map((copied) => {
    const { schedule = null, rules = [] } = copied ?? {};
    return settingsOf({ ...target, schedule, rules }, dashboards, clock);
  });
  return next.flatMap(([label, value, after], place) => {
    const [, oldValue, before] = old[place];
    const isSame = sortedJson([value]) === sortedJson([oldValue]);
    return isSame ? [] : [{ label, before, after }];
  });
};

/** What is in the way of a copy, each with its place. */
export const problemTexts = (
  { problems, after }: CopyReview,
  language: string
): string[] => {
  const { dashboard, rules, list, copy } = strings.displays;
  const timeOf = (minutes = 0): string => durationText(minutes, language);
  return problems.map((problem) => {
    const { dashboardId: id, dashboardName: name, pictureSize } = problem;
    const label = chosenLabel({ id, name, state: STATES[problem.code] });
    const what = pictureSize ? `${label} · ${pictureSize}` : label;
    if (problem.place === "dashboard") return `${dashboard}: ${what}`;
    if (problem.ruleName !== undefined) {
      return rules.about(problem.ruleName, what);
    }
    const entries = after.schedule?.list ?? [];
    const place = entries.findIndex((entry) => entry.id === problem.entryId);
    const turn = copy.inList(what, place + 1);
    if (problem.code !== "turn_too_short") return turn;
    const { minutes, minimumMinutes } = problem;
    return list.page.tooShort(turn, timeOf(minutes), timeOf(minimumMinutes));
  });
};

/** What is not simply copied. Two buttons of a rule say the same. */
export const noteTexts = (
  { notes }: CopyReview,
  source: ScheduledDisplay,
  target: ScheduledDisplay
): string[] => {
  const { copy, rules } = strings.displays;
  const texts = notes.map(({ code, ruleName: name }) => {
    const note = copy.notes[code];
    const text =
      typeof note === "string" ? note : note(source.name, target.name);
    return name === undefined ? text : rules.about(name ?? rules.unnamed, text);
  });
  return [...new Set(texts)];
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

/** What became of a copy that did not work. The next review says how it is now. */
export const copyFailure = (error: unknown): string => {
  const { unsure, changed } = strings.displays.copy;
  return isUnanswered(error) || isSaveUnconfirmed(error) ? unsure : changed;
};
