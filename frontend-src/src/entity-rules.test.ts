import { describe, expect, it } from "vitest";
import fixture from "../../tests/fixtures/rule_templates.json";
import {
  conditionTemplate,
  isKnownBinding,
  rulesTemplate,
} from "./entity-rules";
import { isSingleExpression } from "./expressions";
import { primitiveDefinitions } from "./test-support";
import type { ColorRule, Comparison, RulesBinding } from "./types";

const KITCHEN = "sensor.kitchen";
const HOT: ColorRule = { is: "above", value: 25, color: "red" };
const EMPTY: ColorRule = { ...HOT, color: null };

const rules = (...chosen: ColorRule[]): RulesBinding => ({
  kind: "rules",
  entity: KITCHEN,
  rules: chosen,
});

const onlyWhen = (when: Comparison) =>
  ({ kind: "condition", entity: KITCHEN, when }) as const;

const fieldsOf = (type: string) =>
  primitiveDefinitions.find((definition) => definition.type === type)?.fields ??
  [];

describe("what depends on an entity", () => {
  const known = (key: string, value: unknown, type = "rectangle") =>
    isKnownBinding(key, value, fieldsOf(type));

  it("is known for each color of a primitive and the visibility of any element", () => {
    expect(known("fill", rules(EMPTY))).toBe(true);
    expect(known("fill", rules({ ...HOT, color: "accent" }))).toBe(true);
    expect(known("outline", rules(HOT, HOT, HOT, HOT))).toBe(true);
    expect(known("visible", onlyWhen({ is: "equal", value: "" }), "")).toBe(
      true
    );
  });

  it.each<[string, string, unknown]>([
    ["a color with a condition", "fill", onlyWhen(HOT)],
    ["a visibility with rules", "visible", rules(HOT)],
    ["a field without a color", "width", rules(HOT)],
    ["no rule", "fill", rules()],
    ["too many rules", "fill", rules(HOT, HOT, HOT, HOT, HOT)],
    ["a rule that says more", "fill", rules({ ...HOT, size: 3 } as ColorRule)],
    [
      "a rule without a color",
      "fill",
      rules({ is: "above", value: 1 } as ColorRule),
    ],
    ["more than the rules", "fill", { ...rules(HOT), attribute: "x" }],
    [
      "a limit that is a word",
      "visible",
      onlyWhen({ is: "above", value: "25" } as unknown as Comparison),
    ],
    [
      "another comparison",
      "visible",
      onlyWhen({ is: "between", value: 25 } as unknown as Comparison),
    ],
    ["nothing", "fill", null],
    ["no color where there must be one", "outline", rules(EMPTY)],
    ["a color that no display has", "fill", rules({ ...HOT, color: "pink" })],
    [
      "a limit that is too high",
      "visible",
      onlyWhen({ is: "above", value: 2e15 }),
    ],
    [
      "a word that no state can be",
      "visible",
      onlyWhen({ is: "equal", value: "x".repeat(256) }),
    ],
  ])("is not known with %s", (_name, key, value) => {
    expect(known(key, value)).toBe(false);
  });
});

/** `test_entity_rules.py` draws the templates of this file and compares what they give. */
describe("the template that starts from rules", () => {
  it.each(fixture.colors)("has $name", ({ rules: chosen, template }) => {
    expect(rulesTemplate(rules(...(chosen as ColorRule[])), "black")).toBe(
      template
    );
  });

  // A container takes no other kind of template for the visibility.
  it.each(fixture.conditions)("is one expression for $name", (one) => {
    const template = conditionTemplate(onlyWhen(one.when as Comparison));

    expect(template).toBe(one.template);
    expect(isSingleExpression(template)).toBe(true);
  });

  it("has no color where there is none", () => {
    expect(rulesTemplate(rules(HOT), null)).toMatch(/ else none \}\}$/);
  });
});
