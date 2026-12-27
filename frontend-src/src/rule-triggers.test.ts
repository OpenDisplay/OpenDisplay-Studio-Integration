import { describe, expect, it } from "vitest";
import type { Clock } from "./moment-text";
import {
  buttonTrigger,
  startsText,
  timeTrigger,
  triggersFailure,
} from "./rule-triggers";
import type { ScheduledDisplay } from "./types";

const SUN = { trigger: "sun", event: "sunset" };
const many = (count: number) => Array.from({ length: count }, () => SUN);

/** Triggers with a text of this many bytes. */
const long = (bytes: number) => [
  { trigger: "template", value_template: "ä" + "x".repeat(bytes - 2) },
];

describe("what is wrong with the triggers of a rule", () => {
  it("is nothing if one of up to 10 is on", () => {
    expect(triggersFailure([SUN])).toBe("");
    expect(triggersFailure([{ ...SUN, enabled: false }, SUN])).toBe("");
    // Only Home Assistant knows what a template says.
    expect(triggersFailure([{ ...SUN, enabled: "{{ false }}" }])).toBe("");
    expect(triggersFailure(many(10))).toBe("");
  });

  it("is that there is none, that all are off, or too many", () => {
    expect(triggersFailure([])).toMatch(/at least one/);
    expect(triggersFailure([{ ...SUN, enabled: false }])).toMatch(/turned off/);
    expect(triggersFailure(many(11))).toMatch(/at most 10/);
  });

  it("is that they are too long, but near the limit the backend decides", () => {
    // The backend writes this number shorter, and then it is less than 16 KB.
    const small = [{ trigger: "event", x: 0.00001, note: "x".repeat(16_299) }];
    expect(triggersFailure(small)).toBe("");
    expect(triggersFailure(long(16 * 1024))).toMatch(/too long/);
  });
});

describe("what starts a rule in words", () => {
  const CLOCK: Clock = { language: "en", locale: undefined, now: new Date(0) };
  const up = { entityId: "event.up", name: "Up", pressType: "press_start" };
  const old = { entityId: "event.old", name: "Old", pressType: "button_up" };
  const touchEntityId = "event.touch";
  const display = {
    buttons: [up, old],
    touchEntityId,
  } as unknown as ScheduledDisplay;
  const text = (...triggers: Record<string, unknown>[]) =>
    startsText(triggers, display, {
      ...CLOCK,
      locale: { language: "en", time_format: "24" },
    });

  it("is a time or a button of the display", () => {
    expect(text(timeTrigger())).toBe("Started by: 07:00");
    expect(text(buttonTrigger(old), { trigger: "time", at: "18:30" })).toBe(
      "Started by: Old, 18:30"
    );
    expect(text({ ...timeTrigger(), enabled: false })).toBe("");
    const times = ["07:00:10", "07:00:50"];
    expect(text(...times.map((at) => ({ trigger: "time", at })))).toBe(
      "Started by: 07:00:10, 07:00:50"
    );
  });

  it("is a touch area or a swipe, also several in one trigger", () => {
    const tap = buttonTrigger({ entityId: touchEntityId, pressType: "Lamp" });
    const both = { ...tap, options: { event_type: ["swipe_left", "Off"] } };
    expect(text(tap, both)).toBe(
      "Started by: Touch area Lamp, Swipe left, Touch area Off"
    );
    const plain = {
      ...tap,
      target: { entity_id: touchEntityId },
      options: { event_type: "Lamp" },
    };
    expect(text(plain)).toBe("Started by: Touch area Lamp");
    expect(text({ ...plain, options: { ...plain.options, for: 1 } })).toBe(
      "Started by: something in Home Assistant"
    );
  });

  it("says no more about others than that there are some", () => {
    const other = "something in Home Assistant";
    const releases = buttonTrigger({ ...up, pressType: "press_end" });
    const weekly = { ...timeTrigger(), weekday: ["mon"] };
    // Home Assistant takes that for off, and Studio stores it as it is.
    const unclear = { ...timeTrigger(), enabled: "off" };
    const variable = { trigger: "time", at: "input_datetime.wake_up" };
    for (const trigger of [SUN, releases, weekly, variable, unclear]) {
      expect(text(trigger)).toBe(`Started by: ${other}`);
    }
    expect(text(SUN, buttonTrigger(up), SUN)).toBe(`Started by: ${other}, Up`);
  });
});
