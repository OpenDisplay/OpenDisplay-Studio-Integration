import { describe, expect, it } from "vitest";
import {
  comparisonsFor,
  sessionOf,
  storedRules,
  withComparison,
  withDraft,
  withNewRow,
  withPalette,
  withRow,
  type RuleRow,
} from "./rule-rows";
import { isKnownBinding } from "./entity-rules";
import { primitiveDefinitions } from "./test-support";
import type { ColorRule, RulesBinding } from "./types";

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

const rowsWith = (...rules: ColorRule[]): RuleRow[] => {
  const binding: RulesBinding = { kind: "rules", entity: "sensor.x", rules };
  return sessionOf(binding)?.rows ?? [];
};
const DOOR = { state: "off", attributes: {} };

/** The rules after a value is typed in one of the rows. */
const typed = (rows: RuleRow[], index: number, value?: string | number) =>
  storedRules(withRow(rows, withDraft(rows[index], { value })));

describe("a new rule", () => {
  it("is stored once it has a value, which can be an empty word", () => {
    const [row] = withNewRow([], DOOR, "red");
    expect(storedRules([row])).toEqual([]);

    expect(typed([row], 0, "")).toEqual([
      { is: "equal", value: "", color: "red" },
    ]);
  });

  it("is not stored for an emptied number", () => {
    const [row] = withNewRow([], undefined, "red");

    expect(typed([row], 0)).toEqual([]);
  });

  it("compares as the last one does, if that makes sense for the entity", () => {
    expect(withNewRow(rowsWith(NOT_OFF), DOOR, "red")[1].draft.is).toBe(
      "not_equal"
    );
    expect(withNewRow(rowsWith(above(25)), DOOR, "red")[1].draft.is).toBe(
      "equal"
    );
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

  it("puts a rule that could never count before the one that covers it", () => {
    const rows = rowsWith(above(25), below(10), above(5));

    expect(typed(rows, 2, 30)).toEqual([above(30), above(25), below(10)]);
  });

  // A state can fit both, and then the order decides the color.
  it("puts no other rule past one that compares in another way", () => {
    const rows = rowsWith(above(25), below(20), above(5));

    expect(typed(rows, 2, 10)).toEqual([above(25), below(20), above(10)]);
    expect(typed(rows, 2, 25)).toEqual([above(25), below(20), above(25)]);
  });

  it("stays as it was written until a limit changes", () => {
    const written = [above(20, "yellow"), above(25)];
    const rows = rowsWith(...written);
    expect(storedRules(rows)).toEqual(written);

    const [first] = rows;
    const recolored = withDraft(first, { color: "blue" });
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

  it.each(["1e16", "-1e16", "0x10"])("takes no limit from %s", (value) => {
    const rule: ColorRule = { is: "equal", value, color: "red" };
    const [row] = rowsWith(rule);
    const [waiting] = withRow([row], withComparison(row, "above"));

    expect(waiting.draft.value).toBeUndefined();
    expect(storedRules([waiting])).toEqual([rule]);
  });
});

describe("the comparisons to choose from", () => {
  const WORDS = ["equal", "not_equal"];
  const ALL = ["above", "below", ...WORDS];

  it("leaves out limits for an entity with words, unless a rule has one", () => {
    expect(comparisonsFor(DOOR, "equal")).toEqual(WORDS);
    expect(comparisonsFor(DOOR, "above")).toEqual(["above", ...WORDS]);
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

describe("a_rule_with_a_free_color_can_be_edited", () => {
  const FREE = "#12ab34";

  it("is known, and keeps its color when the limit changes", () => {
    const binding: RulesBinding = {
      kind: "rules",
      entity: "sensor.x",
      rules: [above(25, FREE)],
    };
    const fields =
      primitiveDefinitions.find(({ type }) => type === "text")?.fields ?? [];
    expect(isKnownBinding("color", binding, fields)).toBe(true);

    expect(typed(rowsWith(above(25, FREE)), 0, 30)).toEqual([above(30, FREE)]);
  });

  it("keeps it for a rule without a value on another display", () => {
    const rows = withNewRow([], undefined, FREE);

    expect(withPalette(rows, "bw", "black")).toEqual(rows);

    // Orange is a color of another display, although it is stored as a code.
    const [orange] = withPalette(
      withNewRow([], undefined, "#ff8000"),
      "bw",
      "black"
    );
    expect(orange.draft.color).toBe("white");
  });
});
