import { strings } from "./strings";
import type { DisplayRule, MinuteRange } from "./types";

/**
 * How long a rule lasts, as the user types it. That can be incomplete, while a rule is only
 * stored with an end that the backend takes. These are pure functions.
 */

export const END_KINDS = ["stays", "for", "until"] as const;
export type EndKind = (typeof END_KINDS)[number];

export interface RuleEnd {
  kind: EndKind;
  /** Both stay while another kind is chosen, so that they are there again later. */
  minutes: string;
  time: string;
}

type StoredEnd = Pick<DisplayRule, "forMinutes" | "until">;

/** As in the backend, up to 7 days. */
export const RULE_MINUTES: MinuteRange = [1, 7 * 24 * 60];
/** What a user finds who chooses another kind of end. */
const FIRST: RuleEnd = { kind: "stays", minutes: "10", time: "18:00" };

/** The end that is stored, with what was typed for the other kinds. */
export const endOf = (
  { forMinutes, until }: StoredEnd,
  typed: RuleEnd = FIRST
): RuleEnd => {
  const texts = {
    minutes: String(forMinutes ?? typed.minutes),
    time: until ?? typed.time,
  };
  if (forMinutes !== null) return { kind: "for", ...texts };
  return { kind: until === null ? "stays" : "until", ...texts };
};

/** Whether both mean the same, whatever was typed for another kind. */
export const isSameEnd = (one: RuleEnd, other: RuleEnd): boolean => {
  if (one.kind !== other.kind) return false;
  if (one.kind === "for") return one.minutes === other.minutes;
  return one.kind === "stays" || one.time === other.time;
};

/** Whether a typed text is a whole number in a range. */
export const isWholeIn = (
  text: string,
  [first, last]: MinuteRange
): boolean => {
  const count = Number(text);
  return Number.isInteger(count) && count >= first && count <= last;
};

/** Why the end cannot be stored, or nothing. */
export const endFailure = ({ kind, minutes, time }: RuleEnd): string => {
  const { minutesWrong, timeMissing } = strings.displays.rules.page;
  if (kind === "until") return time === "" ? timeMissing : "";
  if (kind === "stays") return "";
  const [first, last] = RULE_MINUTES;
  return isWholeIn(minutes, RULE_MINUTES) ? "" : minutesWrong(first, last);
};

/** The end as it is stored. There is none as long as something is wrong with it. */
export const storedEnd = (end: RuleEnd): StoredEnd | undefined => {
  if (endFailure(end)) return undefined;
  const { kind, minutes, time } = end;
  return {
    forMinutes: kind === "for" ? Number(minutes) : null,
    until: kind === "until" ? time : null,
  };
};

/** A time as such, and not that of a helper, a sensor or a template. */
const isClockTime = (at: unknown): boolean =>
  typeof at === "string" && /^\d{1,2}(:\d{2}){1,2}$/.test(at);

/**
 * Whether Studio can start the rule later for this, see `rule_clock.py`. Home Assistant took
 * another key for the kind of a trigger before.
 */
const isFixedTime = (one: Record<string, unknown>): boolean => {
  const isOn = one.enabled === undefined || one.enabled === true;
  const isTime = (one.trigger ?? one.platform) === "time";
  return isOn && isTime && [one.at].flat().some(isClockTime);
};

/** What the user should know about an end before it is saved. */
export const endHelp = (
  { kind }: RuleEnd,
  rule: Pick<DisplayRule, "triggers" | "enabled">,
  {
    runs,
    isEdited,
    isStartNew = false,
  }: { runs?: "this" | "other"; isEdited: boolean; isStartNew?: boolean }
): string[] => {
  if (kind === "stays") return [];
  const text = strings.displays.rules.page;
  const isIdle = rule.enabled && runs !== "this";
  const mayStart = isIdle && (isEdited || isStartNew);
  return [
    ...(kind === "for" ? [text.countsFromStart] : []),
    ...(runs === "this" ? [text.runsNow] : []),
    // The display only tells which rule is shown, and not which others go on.
    ...(isIdle && isEdited && runs === "other" ? [text.mayRun] : []),
    ...(mayStart && rule.triggers.some(isFixedTime) ? [text.startsNow] : []),
  ];
};
