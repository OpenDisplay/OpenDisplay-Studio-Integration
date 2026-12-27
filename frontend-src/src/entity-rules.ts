import { isEntityBinding } from "./entity-value";
import { quoted, VISIBLE_KEY } from "./expressions";
import type {
  Binding,
  ColorRule,
  Comparison,
  ConditionBinding,
  PrimitiveField,
  RulesBinding,
} from "./types";

/** How many rules the backend takes for one color. */
const MAX_COLOR_RULES = 4;
/** What the state of an entity is without a value; then no rule fits. */
const NO_STATES = ["unknown", "unavailable"];

const partsOf = (value: unknown): Map<string, unknown> =>
  new Map(
    typeof value === "object" && value !== null ? Object.entries(value) : []
  );

/** Whether an object has exactly these parts, so nothing that this version would lose. */
const hasOnly = (parts: Map<string, unknown>, ...keys: string[]): boolean =>
  parts.size === keys.length && keys.every((key) => parts.has(key));

const isComparison = (parts: Map<string, unknown>): boolean => {
  const value = parts.get("value");
  switch (parts.get("is")) {
    case "above":
    case "below":
      return typeof value === "number";
    case "equal":
    case "not_equal":
      return typeof value === "string";
    default:
      return false;
  }
};

const isColorRule = (value: unknown): boolean => {
  const parts = partsOf(value);
  const color = parts.get("color");
  return (
    hasOnly(parts, "is", "value", "color") &&
    isComparison(parts) &&
    (color === null || typeof color === "string")
  );
};

const isRulesBinding = (value: unknown): value is RulesBinding => {
  const parts = partsOf(value);
  const rules = parts.get("rules");
  return (
    hasOnly(parts, "kind", "entity", "rules") &&
    parts.get("kind") === "rules" &&
    typeof parts.get("entity") === "string" &&
    Array.isArray(rules) &&
    rules.length > 0 &&
    rules.length <= MAX_COLOR_RULES &&
    rules.every(isColorRule)
  );
};

const isConditionBinding = (value: unknown): value is ConditionBinding => {
  const parts = partsOf(value);
  const when = partsOf(parts.get("when"));
  return (
    hasOnly(parts, "kind", "entity", "when") &&
    parts.get("kind") === "condition" &&
    typeof parts.get("entity") === "string" &&
    hasOnly(when, "is", "value") &&
    isComparison(when)
  );
};

/**
 * Whether this version of Studio knows what a field has in `bindings`. The backend refuses
 * the same (`bindings.py`). `fields` are those of a primitive, and other elements have none.
 */
export const isKnownBinding = (
  key: string,
  value: unknown,
  fields: PrimitiveField[]
): value is Binding => {
  if (key === VISIBLE_KEY) return isConditionBinding(value);
  const field = fields.find((candidate) => candidate.key === key);
  if (field?.shape === "color") return isRulesBinding(value);
  return Boolean(field?.entityValue) && isEntityBinding(value);
};

/**
 * What a template asks to find out whether a comparison fits. With its own limit as the
 * default, a state that is no number is neither above nor below it.
 */
const question = (
  entity: string,
  comparison: Comparison | ColorRule
): string => {
  const state = `states(${quoted(entity)})`;
  switch (comparison.is) {
    case "above":
      return `${state} | float(${comparison.value}) > ${comparison.value}`;
    case "below":
      return `${state} | float(${comparison.value}) < ${comparison.value}`;
    case "equal":
      return `${state} == ${quoted(comparison.value)}`;
    case "not_equal": {
      const others = [comparison.value, ...NO_STATES].map(quoted).join(", ");
      return `${state} not in [${others}]`;
    }
  }
};

/** A color in a template; an empty one, such as no fill, is `none`. */
const colorText = (color: unknown): string =>
  typeof color === "string" ? quoted(color) : "none";

/** The template that a color with rules starts with. It gives the same colors. */
export const rulesTemplate = (
  { entity, rules }: RulesBinding,
  normal: unknown
): string => {
  const choices = rules.map(
    (rule) => `${colorText(rule.color)} if ${question(entity, rule)} else `
  );
  return `{{ ${choices.join("")}${colorText(normal)} }}`;
};

/** The template that the visibility starts with when it has a condition. */
export const conditionTemplate = ({ entity, when }: ConditionBinding): string =>
  `{{ ${question(entity, when)} }}`;
