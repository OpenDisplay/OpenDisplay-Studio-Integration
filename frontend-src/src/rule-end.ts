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
const FIRST_MINUTES = 10;
const FIRST_TIME = "18:00";

export const endOf = ({ forMinutes, until }: StoredEnd): RuleEnd => {
  const texts = {
    minutes: String(forMinutes ?? FIRST_MINUTES),
    time: until ?? FIRST_TIME,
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

/** Why the end cannot be stored, or nothing. */
export const endFailure = ({ kind, minutes, time }: RuleEnd): string => {
  const { minutesWrong, timeMissing } = strings.displays.rules.page;
  if (kind === "until") return time === "" ? timeMissing : "";
  if (kind === "stays") return "";
  const [first, last] = RULE_MINUTES;
  const count = Number(minutes);
  const isTaken = Number.isInteger(count) && count >= first && count <= last;
  return isTaken ? "" : minutesWrong(first, last);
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

/** Home Assistant took another key for the kind of a trigger before. */
const isFixedTime = ({ trigger, platform }: Record<string, unknown>): boolean =>
  (trigger ?? platform) === "time";

/** What the user should know about an end before it is saved. */
export const endHelp = (
  { kind }: RuleEnd,
  { triggers, enabled }: Pick<DisplayRule, "triggers" | "enabled">,
  { isRunning, isEdited }: { isRunning: boolean; isEdited: boolean }
): string[] => {
  if (kind === "stays") return [];
  const { countsFromStart, runsNow, startsNow } = strings.displays.rules.page;
  const canStart =
    isEdited && enabled && !isRunning && triggers.some(isFixedTime);
  return [
    ...(kind === "for" ? [countsFromStart] : []),
    ...(isRunning ? [runsNow] : []),
    ...(canStart ? [startsNow] : []),
  ];
};
