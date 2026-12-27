import { describe, expect, it } from "vitest";
import {
  comparisonsFor,
  newRuleRow,
  rowsOf,
  storedRules,
  withComparison,
  withRow,
  withValue,
  type RuleRow,
} from "./rule-rows";
import type { ColorRule } from "./types";

const above = (value: number, color = "red"): ColorRule => ({
  is: "above",
  value,
  color,
});
const below = (value: number): ColorRule => ({
  is: "below",
  value,
  color: "blue",
});
const NOT_OFF: ColorRule = { is: "not_equal", value: "off", color: "yellow" };

const rowsWith = (...rules: ColorRule[]): RuleRow[] =>
  rowsOf({ kind: "rules", entity: "sensor.kitchen", rules });

/** The rules after a value is typed in one of the rows. */
const typed = (rows: RuleRow[], index: number, value: unknown) =>
  storedRules(withRow(rows, withValue(rows[index], value)));

describe("a new rule", () => {
  it("is stored once it has a value, which can be an empty word", () => {
    const row = newRuleRow([], { is: "equal", color: "red" });
    expect(storedRules([row])).toEqual([]);

    expect(typed([row], 0, "")).toEqual([
      { is: "equal", value: "", color: "red" },
    ]);
  });

  it("is not stored for an emptied number", () => {
    const row = newRuleRow([], { is: "above", color: "red" });

    expect(typed([row], 0, undefined)).toEqual([]);
  });
});

describe("the order of rules", () => {
  it("puts the limit that fits less often first, however it was typed", () => {
    const rows = rowsWith(above(25), above(20, "yellow"));
    expect(typed(rows, 1, 30)).toEqual([above(30, "yellow"), above(25)]);

    expect(typed(rowsWith(below(5), below(10)), 1, 0)).toEqual([
      below(0),
      below(5),
    ]);
  });

  // A state can fit both, and then the order decides the color.
  it("never puts a rule past one that compares in another way", () => {
    const rows = rowsWith(above(25), NOT_OFF, above(10));

    expect(typed(rows, 2, 30)).toEqual([above(25), NOT_OFF, above(30)]);
  });

  it("stays as it was written until a limit changes", () => {
    const written = [above(20, "yellow"), above(25)];
    const rows = rowsWith(...written);
    expect(storedRules(rows)).toEqual(written);

    const [first] = rows;
    const recolored = { ...first, draft: { ...first.draft, color: "blue" } };
    expect(storedRules(withRow(rows, recolored))).toEqual([
      above(20, "blue"),
      above(25),
    ]);
  });
});

describe("another comparison", () => {
  it("keeps a limit that makes sense for both", () => {
    const [row] = rowsWith(above(25));

    expect(storedRules(withRow([row], withComparison(row, "below")))).toEqual([
      { ...above(25), is: "below" },
    ]);
    expect(storedRules(withRow([row], withComparison(row, "equal")))).toEqual([
      { is: "equal", value: "25", color: "red" },
    ]);
  });

  it("keeps the old rule until a limit is typed, and gives it back", () => {
    const [row] = rowsWith(NOT_OFF);
    const [waiting] = withRow([row], withComparison(row, "above"));
    expect(waiting.draft.value).toBeUndefined();
    expect(storedRules([waiting])).toEqual([NOT_OFF]);

    expect(withComparison(waiting, "not_equal").draft).toEqual(NOT_OFF);
    expect(typed([waiting], 0, 3)).toEqual([above(3, "yellow")]);
  });
});

describe("the comparisons to choose from", () => {
  const WORDS = ["equal", "not_equal"];
  const ALL = ["above", "below", ...WORDS];

  it("leaves out limits for an entity with words, unless a rule has one", () => {
    const door = { state: "off", attributes: {} };

    expect(comparisonsFor(door, "equal")).toEqual(WORDS);
    expect(comparisonsFor(door, "above")).toEqual(["above", ...WORDS]);
  });

  it.each([
    ["a number", { state: "21.5" }],
    ["no number now", { state: "", attributes: { unit_of_measurement: "W" } }],
    ["no state now", { state: "unavailable" }],
    ["nothing that is known", undefined],
  ])("has all for an entity with %s", (_name, state) => {
    expect(comparisonsFor(state, "equal")).toEqual(ALL);
  });
});
