import { isUsable } from "./display-rules";
import { isOver, nameOf, usesList } from "./display-schedules";
import { isMidnight, momentText, type Clock } from "./moment-text";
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

/** The time of a turn is not certain, and then neither is what a list shows later. */
const wordsFor = (
  { dashboardId, cause, ruleName }: ComingChange,
  isAfterTurn: boolean,
  nameFor: (dashboardId: string) => string
): Pick<ComingRow, "what" | "more"> => {
  const text = strings.displays.coming;
  if (dashboardId === null) return { what: text.pauseEnds, more: "" };
  const name = nameFor(dashboardId);
  const what = cause === "rule_ended" ? text.backTo(name) : name;
  const isLikely = isAfterTurn && cause !== "rule" && cause !== "turn";
  const reason = ruleName ? text.byRule(ruleName) : "";
  return {
    what: isLikely ? text.probably(what) : what,
    more: cause === "pause_ended" ? text.afterPause : reason,
  };
};

const comingRows = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): ComingRow[] => {
  const text = strings.displays.coming;
  const items = display.coming?.items ?? [];
  const firstTurn = items.findIndex(({ cause }) => cause === "turn");
  const nameFor = (id: string): string =>
    nameOf(id, display, dashboards) ?? strings.displays.rules.someDashboard;
  return items.flatMap((item, place): ComingRow[] => {
    const { at, cause, inTurnUntil } = item;
    const goesOn = Boolean(inTurnUntil) && !isOver(inTurnUntil, clock);
    const end = isMidnight(inTurnUntil, clock)
      ? ""
      : momentText(inTurnUntil, clock);
    if (isOver(at, clock)) {
      return goesOn ? [{ time: "", what: text.inTurn(end), more: "" }] : [];
    }
    const time = momentText(at, clock);
    const words = wordsFor(item, firstTurn >= 0 && place > firstTurn, nameFor);
    return [
      {
        time: cause === "turn" ? text.about(time) : time,
        what: words.what,
        more: goesOn ? text.afterThat(text.inTurn(end)) : words.more,
      },
    ];
  });
};

/** Nothing if nobody knows what comes, or if nothing is set up that could change the display. */
export const comingToday = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): ComingToday | undefined => {
  const { coming, pause, rules } = display;
  if (!coming) return undefined;
  const text = strings.displays.coming;
  const rows = comingRows(display, dashboards, clock);
  const isCut = Boolean(coming.isCut);
  const hasRule = rules.some((rule) => isUsable(rule) && rule.enabled);
  if (rows.length === 0 && !hasRule && !pause && !usesList(display)) {
    return undefined;
  }
  // If told ones are over, the next news can be of another day.
  const isNothing = coming.items.length === 0 && !isCut;
  const nothing = pause?.until === null ? text.untilResumed : text.nothing;
  // Until a pause ends, no rule changes anything.
  const isHeld = Boolean(pause) && rows.length === 0;
  return {
    rows,
    nothing: isNothing ? nothing : "",
    help: hasRule && !isHeld ? text.othersNotListed : "",
    isCut,
  };
};

/** The next change in one short line. Empty if there is none, or nobody knows. */
export const nextChangeText = (
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  clock: Clock
): string => {
  const [first] = comingRows(display, dashboards, clock);
  return first?.time
    ? strings.displays.coming.next(`${first.time} ${first.what}`)
    : "";
};
