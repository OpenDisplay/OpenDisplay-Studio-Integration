import { timeOfDayText, type Clock } from "./moment-text";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import { SWIPES } from "./touch-mark";
import type { DisplayButton, DisplayRule, ScheduledDisplay } from "./types";

/**
 * What Studio itself knows about the triggers of a rule: its shortcuts, how to name them, and
 * what it refuses, see `rules.py`. These are pure functions.
 */

type Triggers = DisplayRule["triggers"];
type Trigger = Triggers[number];
type Press = Omit<DisplayButton, "name">;

/** So many can start a rule. */
export const MOST_STARTS = 10;
const MOST_BYTES = 16 * 1024;

/** The JSON that the backend measures is a little longer, so near the limit only that decides. */
const bytesOf = (triggers: Triggers): number =>
  new TextEncoder().encode(JSON.stringify(triggers)).length;

/** Why the triggers cannot be stored, or nothing. Home Assistant decides the rest. */
export const triggersFailure = (triggers: Triggers): string => {
  const { startMissing, startsOff, tooManyStarts, startTooLong } =
    strings.displays.rules.page;
  if (triggers.length === 0) return startMissing;
  if (triggers.length > MOST_STARTS) return tooManyStarts(MOST_STARTS);
  if (triggers.every(({ enabled }) => enabled === false)) return startsOff;
  return bytesOf(triggers) > MOST_BYTES ? startTooLong : "";
};

/** A time that works at once. The user changes it in the picker. */
export const timeTrigger = (): Trigger => ({ trigger: "time", at: "07:00:00" });

/** Only one of the events of a press, or one press would start the rule twice. */
export const buttonTrigger = ({ entityId, pressType }: Press): Trigger => ({
  trigger: "event.received",
  target: { entity_id: [entityId] },
  options: { event_type: [pressType] },
});

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** The time of a trigger for one fixed time and nothing else, such as `07:00:00`. */
const timeOf = ({ at, ...more }: Trigger): string | undefined => {
  const isPlain = sortedJson(more) === sortedJson({ trigger: "time" });
  return isPlain && typeof at === "string" && TIME.test(at) ? at : undefined;
};

/** Those that are not turned off. Of `enabled` with other values only Home Assistant knows. */
export const working = (triggers: Triggers): Triggers =>
  triggers
    .filter(({ enabled }) => enabled !== false)
    .map((trigger) => {
      const { enabled, ...more } = trigger;
      return enabled === true ? more : trigger;
    });

export const hasTimeOfDay = (triggers: Triggers): boolean =>
  working(triggers).some((trigger) => timeOf(trigger) !== undefined);

export const touchName = (name: string): string => {
  const swipes: Record<string, string> = strings.touch.swipes;
  return SWIPES.includes(name) ? swipes[name] : strings.touch.areaNamed(name);
};

const asList = (value: unknown): unknown =>
  typeof value === "string" ? [value] : value;

/** The touch areas and swipes that start a rule, if the trigger is about nothing else. */
export const touchesIn = (
  trigger: Trigger,
  { touchEntityId: entityId }: ScheduledDisplay
): string[] => {
  const { target, options } = trigger as {
    target?: { entity_id?: unknown };
    options?: { event_type?: unknown };
  };
  const types = asList(options?.event_type);
  if (!entityId || !Array.isArray(types)) return [];
  const plain = {
    ...buttonTrigger({ entityId, pressType: "" }),
    options: { event_type: types },
  };
  const read = {
    ...trigger,
    target: { ...target, entity_id: asList(target?.entity_id) },
    options: { ...options, event_type: types },
  };
  return sortedJson(read) === sortedJson(plain) ? types.map(String) : [];
};

/** What starts a rule: times, and buttons and touch of the display. The rest has one name. */
export const startNames = (
  triggers: Triggers,
  display: ScheduledDisplay,
  clock: Clock
): string[] => {
  const { otherStart } = strings.displays.rules;
  const { buttons = [] } = display;
  const names = new Map(
    buttons.map((one) => [sortedJson(buttonTrigger(one)), one.name])
  );
  const starts = working(triggers).flatMap((trigger) => {
    const time = timeOf(trigger);
    if (time) return timeOfDayText(time, clock);
    const touches = touchesIn(trigger, display).map(touchName);
    if (touches.length > 0) return touches;
    return names.get(sortedJson(trigger)) ?? otherStart;
  });
  return [...new Set(starts)];
};

export const startsText = (
  triggers: Triggers,
  display: ScheduledDisplay,
  clock: Clock
): string => {
  const starts = startNames(triggers, display, clock).join(", ");
  return starts && strings.displays.rules.startedBy(starts);
};
