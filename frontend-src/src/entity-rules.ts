import { isEntityBinding } from "./entity-value";
import { quoted, VISIBLE_KEY } from "./expressions";
import { ACCENT, isColorCode, PALETTE_COLORS } from "./palettes";
import type {
  Binding,
  ColorRule,
  Comparison,
  ConditionBinding,
  PrimitiveField,
  RulesBinding,
} from "./types";

/** How many rules the backend takes for one color. */
export const MAX_COLOR_RULES = 4;
/** The highest limit, with or without a minus, and the longest word it takes. */
export const MAX_LIMIT = 1e15;
export const MAX_STATE_LENGTH = 255;
/** The colors with a value of their own, whichever display has them. */
const EVERY_COLOR = new Set([ACCENT, ...Object.values(PALETTE_COLORS).flat()]);
/** What the state of an entity is without a value; then no rule fits. */
export const NO_STATES = ["unknown", "unavailable"];

const partsOf = (value: unknown): Map<string, unknown> =>
  new Map(
    typeof value === "object" && value !== null ? Object.entries(value) : []
  );

/** Whether an object has exactly these parts, so nothing that this version would lose. */
const hasOnly = (parts: Map<string, unknown>, ...keys: string[]): boolean =>
  parts.size === keys.length && keys.every((key) => parts.has(key));

const DECIMAL = /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i;

/** The limit that a number or a text stands for, if the backend takes it. */
export const limitFrom = (value: unknown): number | undefined => {
  const isText = typeof value === "string" && DECIMAL.test(value);
  const number = isText ? Number(value) : value;
  return typeof number === "number" && Math.abs(number) <= MAX_LIMIT
    ? number
    : undefined;
};

const isComparison = (parts: Map<string, unknown>): boolean => {
  const value = parts.get("value");
  switch (parts.get("is")) {
    case "above":
    case "below":
      return typeof value === "number" && limitFrom(value) === value;
    case "equal":
    case "not_equal":
      return (
        typeof value === "string" &&
        Array.from(value).length <= MAX_STATE_LENGTH
      );
    default:
      return false;
  }
};

const isColor = (value: unknown, field: PrimitiveField): boolean =>
  value === null
    ? Boolean(field.nullable)
    : typeof value === "string" &&
      (EVERY_COLOR.has(value) || isColorCode(value));

const isColorRule = (value: unknown, field: PrimitiveField): boolean => {
  const parts = partsOf(value);
  return (
    hasOnly(parts, "is", "value", "color") &&
    isComparison(parts) &&
    isColor(parts.get("color"), field)
  );
};

const isRulesBinding = (
  value: unknown,
  field: PrimitiveField
): value is RulesBinding => {
  const parts = partsOf(value);
  const rules = parts.get("rules");
  return (
    hasOnly(parts, "kind", "entity", "rules") &&
    parts.get("kind") === "rules" &&
    typeof parts.get("entity") === "string" &&
    Array.isArray(rules) &&
    rules.length > 0 &&
    rules.length <= MAX_COLOR_RULES &&
    rules.every((rule) => isColorRule(rule, field))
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
  if (field?.shape === "color") return isRulesBinding(value, field);
  return Boolean(field?.entityValue) && isEntityBinding(value);
};

/**
 * What a template asks to find out whether a comparison fits, as the backend compares
 * (`_fits` in `bound_values.py`). `inf` and `nan` are no numbers for `is_number` either.
 */
const question = (
  entity: string,
  comparison: Comparison | ColorRule
): string => {
  const state = `states(${quoted(entity)})`;
  const noneOf = (...words: string[]): string =>
    `${state} not in [${words.map(quoted).join(", ")}]`;
  switch (comparison.is) {
    case "above":
      return `is_number(${state}) and ${state} | float > ${comparison.value}`;
    case "below":
      return `is_number(${state}) and ${state} | float < ${comparison.value}`;
    case "equal": {
      const isEqual = `${state} == ${quoted(comparison.value)}`;
      return NO_STATES.includes(comparison.value)
        ? `${noneOf(...NO_STATES)} and ${isEqual}`
        : isEqual;
    }
    case "not_equal":
      return noneOf(comparison.value, ...NO_STATES);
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
