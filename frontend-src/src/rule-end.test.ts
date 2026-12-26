import { describe, expect, it } from "vitest";
import {
  endFailure,
  endHelp,
  endOf,
  storedEnd,
  type RuleEnd,
} from "./rule-end";

const FOR: RuleEnd = { kind: "for", minutes: "10", time: "18:00" };
const UNTIL: RuleEnd = { ...FOR, kind: "until", time: "09:00" };

describe("the end of a rule", () => {
  it("is typed as one of three, and stored as before", () => {
    const stays = { forMinutes: null, until: null };
    const lasting = { forMinutes: 25, until: null };
    const until = { forMinutes: null, until: "09:00" };

    expect(endOf(stays).kind).toBe("stays");
    expect(endOf(lasting)).toMatchObject({ kind: "for", minutes: "25" });
    expect(endOf(until)).toMatchObject({ kind: "until", time: "09:00" });
    for (const end of [stays, lasting, until]) {
      expect(storedEnd(endOf(end))).toEqual(end);
    }
  });

  it.each([
    ["1", 1],
    ["10080", 10_080],
    ["0", undefined],
    ["10081", undefined],
    ["", undefined],
    ["1.5", undefined],
  ])("takes “%s” minutes only as the backend does", (minutes, stored) => {
    const end = { ...FOR, minutes };
    expect(storedEnd(end)?.forMinutes).toBe(stored);
    expect(endFailure(end)).toBe(
      stored === undefined
        ? "Enter whole minutes, from 1 to 10080 (7 days)."
        : ""
    );
  });

  it("needs a time if it has one, whatever was typed as minutes", () => {
    expect(endFailure({ ...UNTIL, minutes: "0" })).toBe("");
    expect(endFailure({ ...UNTIL, time: "" })).toBe("Enter a time.");
    expect(storedEnd({ ...UNTIL, time: "" })).toBeUndefined();
  });
});

describe("what is said about a new end", () => {
  const at = { triggers: [{ trigger: "time", at: "07:00" }], enabled: true };
  const text = (
    end: RuleEnd,
    rule: typeof at,
    now: { isRunning?: boolean; isEdited?: boolean }
  ) =>
    endHelp(end, rule, { isRunning: false, isEdited: true, ...now }).join(" ");

  it("tells what becomes of the rule that runs", () => {
    const runs = "This rule runs now.";
    expect(text(FOR, at, { isRunning: true })).toContain(runs);
    expect(text(FOR, at, {})).not.toContain(runs);
    expect(text({ ...FOR, kind: "stays" }, at, { isRunning: true })).toBe("");
  });

  it("tells that a fixed time of today can count", () => {
    const starts = "it starts as soon as you save";
    expect(text(UNTIL, at, {})).toContain(starts);
    expect(text(UNTIL, at, { isEdited: false })).not.toContain(starts);
    expect(text(UNTIL, { ...at, enabled: false }, {})).not.toContain(starts);
    const other = { ...at, triggers: [{ trigger: "state", at: "" }] };
    expect(text(UNTIL, other, {})).not.toContain(starts);
  });
});
