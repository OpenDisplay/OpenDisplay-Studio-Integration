import { isUsable } from "./display-rules";
import { isOver, nameOf, usesList } from "./display-schedules";
import {
  isAfterToday,
  isMidnight,
  momentText,
  type Clock,
} from "./moment-text";
import { isMessage } from "./short-messages";
import { strings } from "./strings";
import type { ComingChange, Dashboard, ScheduledDisplay } from "./types";

/**
 * What a display shows later today, in words. These are pure functions. The backend works out
 * what changes and when. Here only what is over is left out.
 */

export interface ComingRow {
  /** Empty if only turns go on, because nobody knows when the next one is. */
  time: string;
  /** The dashboard, or what happens. */
  what: string;
  /** Why it is shown, or what comes after it. */
  more: string;
}

export interface ComingToday {
  rows: ComingRow[];
  /** Instead of rows, if it is known that there are none. */
  nothing: string;
  /** What is not known. */
  help: string;
  isCut: boolean;
}

/** Each time at which something of this is over. */
export const comingMoments = ({ coming }: ScheduledDisplay): string[] =>
  coming
    ? [
        ...coming.items.flatMap(({ at, inTurnUntil = at }) => [
          at,
          inTurnUntil,
        ]),
        coming.validUntil,
      ]
    : [];

/** A turn can go on until later than its own line. */
const isShown = ({ at, inTurnUntil }: ComingChange, clock: Clock): boolean =>
  !isOver(inTurnUntil ?? at, clock);

const wordsFor = (
  { dashboardId, cause, ruleName, isLikely }: ComingChange,
  nameFor: (dashboardId: string) => string
): Pick<ComingRow, "what" | "more"> => {
  const text = strings.displays.coming;
  if (dashboardId === null) return { what: text.pauseEnds, more: "" };
  const name = nameFor(dashboardId);
  const back = isMessage(dashboardId)
    ? strings.displays.message.backTo
    : text.backTo(name);
  const what = cause === "rule_ended" ? back : name;
  const reason = ruleName ? text.byRule(ruleName) : "";
  return {
    what: isLikely ? text.probably(what) : what,
    more: cause === "pause_ended" ? text.afterPause : reason,
  };
};

const comingRow = (
  item: ComingChange,
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): ComingRow => {
  const text = strings.displays.coming;
  const { at, cause, inTurnUntil } = item;
  const end = isMidnight(inTurnUntil, clock)
    ? ""
    : momentText(inTurnUntil, clock);
  if (isOver(at, clock)) return { time: "", what: text.inTurn(end), more: "" };
  const time = momentText(at, clock);
  const { what, more } = wordsFor(
    item,
    (id) =>
      nameOf(id, display, dashboards) ?? strings.displays.rules.someDashboard
  );
  return {
    time: cause === "turn" ? text.about(time) : time,
    what,
    more: inTurnUntil ? text.afterThat(text.inTurn(end)) : more,
  };
};

/** What is said if no change is left. Empty if that cannot be said for the rest of the day. */
const nothingText = (
  { coming, pause }: ScheduledDisplay,
  clock: Clock
): string => {
  const text = strings.displays.coming;
  if (pause?.until === null) return text.untilResumed;
  if (!coming || coming.isCut || isOver(coming.validUntil, clock)) return "";
  // The day of the reader can go on after that of Home Assistant.
  return isAfterToday(coming.validUntil, clock) ? text.nothing : "";
};

/** Nothing if there is nothing to say, or if nothing is set up that could change the display. */
export const comingToday = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): ComingToday | undefined => {
  const { coming, pause, rules } = display;
  if (!coming) return undefined;
  const rows = coming.items
    .filter((item) => isShown(item, clock))
    .map((item) => comingRow(item, display, dashboards, clock));
  const isEmpty = rows.length === 0;
  const hasRule = rules.some((rule) => isUsable(rule) && rule.enabled);
  if (isEmpty && !hasRule && !pause && !usesList(display)) return undefined;
  const nothing = isEmpty ? nothingText(display, clock) : "";
  const isCut = Boolean(coming.isCut) && !isOver(coming.validUntil, clock);
  if (isEmpty && !nothing && !isCut) return undefined;
  // Until a pause ends, no rule changes anything.
  const isHeld = Boolean(pause) && isEmpty;
  const help = strings.displays.coming.othersNotListed;
  return { rows, nothing, help: hasRule && !isHeld ? help : "", isCut };
};

/** The next change in one short line, or nothing. When a pause ends is said beside it. */
export const nextChangeText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string => {
  const item = display.coming?.items.find((one) => isShown(one, clock));
  if (!item || item.dashboardId === null) return "";
  const { time, what, more } = comingRow(item, display, dashboards, clock);
  if (!time) return "";
  const { next } = strings.displays.coming;
  const isAfterPause = item.cause === "pause_ended";
  return next(isAfterPause ? `${what} ${more}` : `${time} ${what}`);
};
