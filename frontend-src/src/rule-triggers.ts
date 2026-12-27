import { timeOfDayText, type Clock } from "./moment-text";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import type { DisplayButton, DisplayRule, ScheduledDisplay } from "./types";

/**
 * What Studio itself knows about the triggers of a rule: its shortcuts, how to name them, and
 * what it refuses, see `rules.py`. These are pure functions.
 */

type Triggers = DisplayRule["triggers"];
type Trigger = Triggers[number];

const MOST = 10;
const MOST_BYTES = 16 * 1024;

/** The JSON that the backend measures is a little longer, so near the limit only that decides. */
const bytesOf = (triggers: Triggers): number =>
  new TextEncoder().encode(JSON.stringify(triggers)).length;

/** Why the triggers cannot be stored, or nothing. Home Assistant decides the rest. */
export const triggersFailure = (triggers: Triggers): string => {
  const { startMissing, startsOff, tooManyStarts, startTooLong } =
    strings.displays.rules.page;
  if (triggers.length === 0) return startMissing;
  if (triggers.length > MOST) return tooManyStarts(MOST);
  if (triggers.every(({ enabled }) => enabled === false)) return startsOff;
  return bytesOf(triggers) > MOST_BYTES ? startTooLong : "";
};

/** A time that works at once. The user changes it in the picker. */
export const timeTrigger = (): Trigger => ({ trigger: "time", at: "07:00:00" });

/** Only the begin of a press, or one press would start the rule twice. */
export const buttonTrigger = ({
  entityId,
  pressType,
}: DisplayButton): Trigger => ({
  trigger: "event.received",
  target: { entity_id: [entityId] },
  options: { event_type: [pressType] },
});

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/;

/** The time of a trigger for one fixed time and nothing else, such as `07:00`. */
const timeOf = ({ at, ...more }: Trigger): string | undefined => {
  const isPlain = sortedJson(more) === sortedJson({ trigger: "time" });
  const isTime = typeof at === "string" && TIME.test(at);
  return isPlain && isTime ? at.slice(0, 5) : undefined;
};

/** Those that are turned on. */
const working = (triggers: Triggers): Triggers =>
  triggers.flatMap(({ enabled = true, ...more }) =>
    enabled === false ? [] : [more]
  );

export const hasTimeOfDay = (triggers: Triggers): boolean =>
  working(triggers).some((trigger) => timeOf(trigger) !== undefined);

/** What starts a rule: times and buttons of the display. Everything else has one name. */
export const startsText = (
  triggers: Triggers,
  { buttons = [] }: ScheduledDisplay,
  clock: Clock
): string => {
  const { startedBy, otherStart } = strings.displays.rules;
  const starts = working(triggers).map((trigger) => {
    const time = timeOf(trigger);
    if (time) return timeOfDayText(time, clock);
    const json = sortedJson(trigger);
    return (
      buttons.find((one) => sortedJson(buttonTrigger(one)) === json)?.name ??
      otherStart
    );
  });
  return starts.length > 0 ? startedBy([...new Set(starts)].join(", ")) : "";
};
