import { describe, expect, it } from "vitest";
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
    expect(known("fill", rules({ ...HOT, color: null }))).toBe(true);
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
  ])("is not known with %s", (_name, key, value) => {
    expect(known(key, value)).toBe(false);
  });
});

/** `test_entity_rules.py` has the same templates, and compares what they give. */
describe("the template that starts from rules", () => {
  const words: ColorRule[] = [
    { is: "equal", value: "on", color: "red" },
    { is: "not_equal", value: "off", color: "yellow" },
  ];

  it.each<[string, ColorRule[], string]>([
    [
      "a limit",
      [HOT],
      "{{ 'red' if states('sensor.kitchen') | float(25) > 25 else 'black' }}",
    ],
    [
      "words",
      words,
      "{{ 'red' if states('sensor.kitchen') == 'on' else 'yellow' if " +
        "states('sensor.kitchen') not in ['off', 'unknown', 'unavailable'] " +
        "else 'black' }}",
    ],
  ])("has %s", (_name, chosen, template) => {
    expect(rulesTemplate(rules(...chosen), "black")).toBe(template);
  });

  it("has no color where there is none", () => {
    const hollow = rules({ ...HOT, color: null });

    expect(rulesTemplate(hollow, null)).toMatch(
      /^\{\{ none if .* else none \}\}$/
    );
  });

  it("is one expression for a condition, which a container can have", () => {
    const template = conditionTemplate(onlyWhen({ is: "below", value: -2.5 }));

    expect(template).toBe(
      "{{ states('sensor.kitchen') | float(-2.5) < -2.5 }}"
    );
    expect(isSingleExpression(template)).toBe(true);
  });
});
