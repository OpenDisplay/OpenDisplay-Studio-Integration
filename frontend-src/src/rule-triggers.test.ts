import { describe, expect, it } from "vitest";
import { triggersFailure } from "./rule-triggers";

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
