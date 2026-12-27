import { entryLabel } from "./display-lists";
import {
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
import type {
  CopyProblem,
  CopyReview,
  Dashboard,
  ScheduledDisplay,
  StoredRule,
  UsualDashboard,
} from "./types";

/** What a copy of a schedule changes, in words. The backend decides what is in the way. */

export interface CopyPair {
  source: ScheduledDisplay;
  target: ScheduledDisplay;
}

/** Why a display cannot be chosen. The review knows about each dashboard. */
export const whyNotTo = ({ source, target }: CopyPair): string => {
  if (target.width === null) return strings.displays.sizeUnknown;
  const isSameSize =
    source.width === null ||
    (source.width === target.width && source.height === target.height);
  return isSameSize ? "" : strings.displays.copy.otherSize;
};

/** A setting: its name, what tells it apart from another one, and how it reads. */
type Setting = [label: string, value: unknown, lines: string[]];

const ruleLine = (
  rule: StoredRule,
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string => {
  if (!isUsable(rule)) return ruleName(rule);
  const { copy, rules } = strings.displays;
  const parts = [
    ruleName(rule),
    ruleSentence(rule, display, dashboards, clock),
    startsText(rule.triggers, display, clock),
    rule.urgent ? rules.page.atOnce : "",
    rule.enabled ? "" : copy.off,
  ];
  return parts.filter(Boolean).join(" · ");
};

const settingsOf = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): Setting[] => {
  const { copy, list: listTexts, rules: ruleTexts, ...text } = strings.displays;
  const { rules, defaults } = display;
  const schedule = scheduleOf(display);
  const { dashboardId, list = [], automatic, quietHours } = schedule;
  const { minimumMinutes: shortest, longestMinutes: longest } = schedule;
  const timeOf = (minutes: number): string =>
    durationText(minutes, clock.language);
  const interval = (minutes: number | null, byDefault: number): string =>
    minutes === null ? text.byDefault(timeOf(byDefault)) : timeOf(minutes);
  const turns = list.map(({ dashboardId: id, minutes }) => {
    const time = minutes === null ? listTexts.stays : timeOf(minutes);
    return `${entryLabel(id, display, dashboards)}: ${time}`;
  });
  const kept = turns.length > 0 ? [listTexts.kept(turns.length)] : [];
  const usual = [
    usualLabel(display, dashboards),
    ...(usesList(display) ? turns : kept),
  ];
  const quiet = quietHours
    ? [quietHours.from, quietHours.to].map((time) => timeOfDayText(time, clock))
    : [copy.none];
  const ruleLines = rules.map((rule) =>
    ruleLine(rule, display, dashboards, clock)
  );
  const usualValue = [dashboardId, list.map((one) => ({ ...one, id: "" }))];
  const ruleValues = rules.map((rule) =>
    isUsable(rule) ? { ...storableRule(rule), id: "" } : rule
  );
  const byDefault = intervalsOf(display).longest;
  return [
    [text.dashboard, usualValue, usual],
    [text.automatic, automatic, [automatic ? copy.on : copy.off]],
    [text.shortest, shortest, [interval(shortest, defaults.minimumMinutes)]],
    [text.longest, longest, [interval(longest, byDefault)]],
    [text.quietHours, quietHours, [quiet.join(" – ")]],
    [
      ruleTexts.title,
      ruleValues,
      ruleLines.length > 0 ? ruleLines : [copy.none],
    ],
  ];
};

/** A setting that a copy changes, as it is now and as it will be. */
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

const STATES: Record<CopyProblem["code"], UsualDashboard["state"]> = {
  dashboard_unknown: "deleted",
  dashboard_draft: "draft",
  dashboard_broken: "broken",
  display_size: "other_size",
  turn_too_short: "ready",
};

/** What is in the way of a copy, each with its place. */
export const problemTexts = (
  { problems, after }: CopyReview,
  language: string
): string[] => {
  const { dashboard, rules, list, copy } = strings.displays;
  return problems.map((problem) => {
    const { dashboardId: id, dashboardName: name, pictureSize } = problem;
    const label = chosenLabel({ id, name, state: STATES[problem.code] });
    const what = pictureSize ? `${label} · ${pictureSize}` : label;
    if (problem.place === "dashboard") return `${dashboard}: ${what}`;
    if (problem.ruleName !== undefined) {
      return rules.about(problem.ruleName, what);
    }
    const entries = after.schedule.list ?? [];
    const place = entries.findIndex((entry) => entry.id === problem.entryId);
    const turn = copy.inList(what, place + 1);
    const [time, shortest] = [problem.minutes, problem.minimumMinutes].map(
      (minutes) => (minutes ? durationText(minutes, language) : "")
    );
    return time ? list.page.tooShort(turn, time, shortest) : turn;
  });
};

/** What is not simply copied. Two buttons of a rule say the same. */
export const noteTexts = (
  { notes }: CopyReview,
  { source, target }: CopyPair
): string[] => {
  const { copy, rules } = strings.displays;
  const texts = notes.map(({ code, ruleName: name }) => {
    const text = copy.notes[code](source.name, target.name);
    return name === undefined ? text : rules.about(name ?? rules.unnamed, text);
  });
  return [...new Set(texts)];
};

/** The shortest interval that is short enough for each turn, if nothing else is in the way. */
export const intervalToAllow = (
  { problems }: CopyReview,
  target: ScheduledDisplay
): number | undefined => {
  const minutes = problems.map((problem) => problem.minutes ?? 0);
  if (minutes.length === 0 || minutes.includes(0)) return undefined;
  return intervalFor(target, Math.min(...minutes));
};

/** Why there is no review. */
export const reviewFailure = (error: unknown): string => {
  if (isUnanswered(error)) return strings.photoPart.noAnswer;
  return codeFrom(error) === "no_schedule"
    ? strings.displays.rules.failures.no_normal_dashboard
    : scheduleFailure(error);
};

/** What became of a copy that did not work. The next review says how it is now. */
export const copyFailure = (error: unknown): string => {
  const { unsure, changed } = strings.displays.copy;
  return isUnanswered(error) || isSaveUnconfirmed(error) ? unsure : changed;
};
