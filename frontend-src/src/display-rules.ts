import {
  durationText,
  isOver,
  nameOf,
  scheduleFailure,
} from "./display-schedules";
import { codeFrom } from "./error-message";
import { momentText, timeOfDayText, type Clock } from "./moment-text";
import { hasTimeOfDay, working } from "./rule-triggers";
import { sortedJson } from "./sorted-json";
import { shortText } from "./stored-limits";
import { strings } from "./strings";
import type {
  Dashboard,
  DisplayRule,
  Move,
  RuleChange,
  ScheduledDisplay,
  StoredRule,
} from "./types";

/**
 * The rules of a display in words, and what of a rule is stored. These are pure functions. The
 * backend decides when a rule starts and ends; the clock of the browser may be wrong.
 */

type UsableRule = Extract<StoredRule, DisplayRule>;

/** Of a damaged rule only its name is known, if that. */
export const isUsable = (rule: StoredRule): rule is UsableRule =>
  "triggers" in rule;

export const ruleName = ({ name }: StoredRule): string =>
  name || strings.displays.rules.unnamed;

/** The part of a rule that the backend takes. It refuses what it only tells. */
export const storableRule = ({
  id,
  name,
  enabled,
  triggers,
  show,
  forMinutes,
  until,
  urgent,
}: DisplayRule): DisplayRule => ({
  id,
  name,
  enabled,
  triggers,
  show,
  forMinutes,
  until,
  urgent,
});

export const isSameRule = (one: DisplayRule, other: DisplayRule): boolean =>
  sortedJson(storableRule(one)) === sortedJson(storableRule(other));

/** A dashboard or a step in a list. It is neither if only a newer Studio knows it. */
export const targetOf = ({
  show,
}: {
  show: unknown;
}): { move?: unknown; dashboardId?: string | null } =>
  typeof show === "object" && show !== null ? show : {};

/** Where a rule goes in the list, if it does that. */
export const moveOf = (rule: { show: unknown }): Move | undefined => {
  const { move } = targetOf(rule);
  return move === "next" || move === "previous" ? move : undefined;
};

/** As in the backend, damaged ones included. */
const MOST_RULES = 20;

export const hasAllRules = ({ rules }: ScheduledDisplay): boolean =>
  rules.length >= MOST_RULES;

/** Whether anything can start a rule. If one of several was refused, the others still do. */
const canStart = ({ enabled, triggers, problem }: UsableRule): boolean =>
  enabled && working(triggers).length > (problem === "invalid_trigger" ? 1 : 0);

/** Whether a rule moves the list, whatever the direction. Both go round. */
export const hasMoveRule = ({ rules }: ScheduledDisplay): boolean =>
  rules.some((rule) => isUsable(rule) && canStart(rule) && moveOf(rule));

/** What a rule shows, and for how long. */
export const ruleSentence = (
  rule: UsableRule,
  display: ScheduledDisplay,
  dashboards: Array<Pick<Dashboard, "id" | "name">>,
  clock: Clock
): string => {
  const text = strings.displays.rules;
  const move = moveOf(rule);
  if (move) return text.moves[move];
  const { dashboardId } = targetOf(rule);
  if (dashboardId === undefined) return text.otherShow;
  const { forMinutes, until } = rule;
  const duration =
    forMinutes === null ? "" : durationText(forMinutes, clock.language);
  const end = until === null ? "" : timeOfDayText(until, clock);
  if (dashboardId === null) {
    if (duration) return text.usualFor(duration);
    return end ? text.usualUntil(end) : text.usual;
  }
  const isDeleted = rule.problem === "dashboard_unknown";
  const name = isDeleted
    ? text.deletedDashboard
    : (nameOf(dashboardId, display, dashboards) ?? text.someDashboard);
  if (duration) return text.showsFor(name, duration);
  return end ? text.showsUntil(name, end) : text.shows(name);
};

type PlainProblem = keyof typeof strings.displays.rules.problems;

const isPlainProblem = (problem: string): problem is PlainProblem =>
  Object.hasOwn(strings.displays.rules.problems, problem);

/** The most characters of what Home Assistant says. It can repeat a whole template. */
const MOST_WORDS = 300;

export const shortWords = (words: string): string => {
  const short = shortText(words, MOST_WORDS);
  return short === words ? words : `${short}…`;
};

/** Why a rule does not work and what to do about it, or nothing. */
export const problemText = (rule: StoredRule, clock: Clock): string => {
  const { problem } = rule;
  const text = strings.displays.rules;
  if (!problem) return "";
  if (problem === "invalid_rule") return text.damaged;
  if (problem === "invalid_trigger") {
    return text.triggerRefused(shortWords(rule.problemText ?? ""));
  }
  if (problem === "too_often") {
    if (isOver(rule.ignoredUntil, clock)) return "";
    return text.tooOften(momentText(rule.ignoredUntil, clock));
  }
  // A newer backend may know another problem.
  return isPlainProblem(problem) ? text.problems[problem] : text.unknownProblem;
};

/** Whether a rule runs as far as the page knows. Its end can come before the news of it. */
export const isRunning = (
  { running }: ScheduledDisplay,
  ruleId: string,
  clock: Clock
): boolean =>
  running !== null &&
  running.kind !== "message" &&
  running.ruleId === ruleId &&
  !isOver(running.endsAt, clock);

const isUsualHidden = ({ running, dashboard }: ScheduledDisplay): boolean =>
  running !== null &&
  (running.kind === "message" || running.dashboardId !== dashboard?.id);

/** Whether the display gets another picture if what runs ends now. */
export const canShowUsual = (display: ScheduledDisplay): boolean =>
  isUsualHidden(display) && display.dashboard?.state === "ready";

/** What to do first if there is no usual dashboard to go back to, or nothing. */
export const usualHelp = (display: ScheduledDisplay): string => {
  if (!isUsualHidden(display) || canShowUsual(display)) return "";
  const { message, rules } = strings.displays;
  const { chooseUsual, usualNotShown } =
    display.running?.kind === "message" ? message : rules;
  return display.dashboard ? usualNotShown : chooseUsual;
};

/** Whether a rule starts or ends at a time of the day. */
export const hasFixedTime = (rule: StoredRule): boolean =>
  isUsable(rule) && (rule.until !== null || hasTimeOfDay(rule.triggers));

/** Whether a time shown here is another one on the clock of the reader. */
export const hasOtherTimes = (
  { running, rules }: ScheduledDisplay,
  clock: Clock,
  reader: Clock
): boolean => {
  const now = clock.now.toISOString();
  const shown = [
    running?.endsAt,
    ...rules.filter(isUsable).map(({ ignoredUntil }) => ignoredUntil),
  ].filter((moment) => !isOver(moment, clock));
  // That is a time of any day, so the difference of today counts.
  return [...shown, ...(rules.some(hasFixedTime) ? [now] : [])].some(
    (moment) => momentText(moment, clock) !== momentText(moment, reader)
  );
};

/**
 * In how many milliseconds the first of the times shown here is over, if there is one. `others` are
 * more times that count.
 */
export const nextMoment = (
  { running, rules, turn }: ScheduledDisplay,
  now: Date,
  others: Array<string | undefined> = []
): number | undefined => {
  const ignored = rules.map((rule) =>
    isUsable(rule) ? rule.ignoredUntil : undefined
  );
  const left = [running?.endsAt, turn?.endsAt, ...ignored, ...others]
    .map((moment) => Date.parse(moment ?? "") - now.getTime())
    .filter((time) => time > 0);
  return left.length > 0 ? Math.min(...left) : undefined;
};

/** Whether a display is now as this change makes it. */
export const isChangedAs = (
  { rules, running }: ScheduledDisplay,
  change: RuleChange
): boolean => {
  if (change.type === "end") return running === null;
  if (change.type === "delete") {
    return !rules.some(({ id }) => id === change.id);
  }
  const usable = rules.filter(isUsable);
  if (change.type === "turn") {
    const { id, enabled } = change;
    return usable.some((rule) => rule.id === id && rule.enabled === enabled);
  }
  return usable.some((rule) => isSameRule(rule, change.rule));
};

/** Why a change of a rule was not stored, or that nobody knows. */
export const ruleFailure = (error: unknown): string => {
  const failures: Record<string, string> = strings.displays.rules.failures;
  const code = codeFrom(error) ?? "";
  return Object.hasOwn(failures, code)
    ? failures[code]
    : scheduleFailure(error);
};
