import { describe, expect, it } from "vitest";
import { triggersFailure } from "./rule-triggers";

const SUN = { trigger: "sun", event: "sunset" };
const many = (count: number) => Array.from({ length: count }, () => SUN);

/** Triggers of exactly this many bytes in the JSON that the backend measures. */
const triggersOf = (bytes: number) => {
  // `[{"trigger": "template", "value_template": ""}]`, with a space after `:` and `,`.
  const frame = 47;
  // What looks like JSON inside a text gets no more spaces. It has 4 bytes.
  const text = "ä,:" + "x".repeat(bytes - frame - 4);
  return [{ trigger: "template", value_template: text }];
};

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

  it("is more than 16 KB, counted as in the backend", () => {
    expect(triggersFailure(triggersOf(16 * 1024))).toBe("");
    expect(triggersFailure(triggersOf(16 * 1024 + 1))).toMatch(/too long/);
  });
});
