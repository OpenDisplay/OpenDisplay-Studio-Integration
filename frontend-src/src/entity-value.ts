import { quoted } from "./expressions";
import { shortText } from "./stored-limits";
import { strings } from "./strings";
import type { EntityBinding, PrimitiveField } from "./types";

/** What the backend takes for the texts around a value and for an own unit. */
const MAX_PART_LENGTH = 100;
const DECIMALS = ["auto", "0", "1", "2", "3"];
/** The choice of a unit that the user writes, which is stored as its text. */
const OWN_UNIT = "own";

export interface EntityValueField {
  field: PrimitiveField;
  value: string;
}

/** Shows an entity as it is reported, or with the settings that another one had. */
export const entityValue = (
  entity: string,
  previous?: EntityBinding
): EntityBinding => ({
  kind: "entity",
  entity,
  decimals: previous?.decimals ?? "auto",
  unit: previous?.unit ?? "auto",
  before: previous?.before ?? "",
  after: previous?.after ?? "",
});

const isUnit = (value: unknown): boolean => {
  if (typeof value !== "object" || value === null) {
    return value === "auto" || value === "none";
  }
  return "text" in value && typeof value.text === "string";
};

const isDecimals = (value: unknown): boolean =>
  value === "auto" || typeof value === "number";

const isText = (value: unknown): boolean => typeof value === "string";

const PARTS: Record<keyof EntityBinding, (value: unknown) => boolean> = {
  kind: (value) => value === "entity",
  entity: isText,
  decimals: isDecimals,
  unit: isUnit,
  before: isText,
  after: isText,
};

/** Whether something from outside, such as another version of Studio, is such a binding. */
export const isEntityBinding = (value: unknown): value is EntityBinding => {
  if (typeof value !== "object" || value === null) return false;
  const found = new Map<string, unknown>(Object.entries(value));
  const known = Object.entries(PARTS);
  return (
    found.size === known.length &&
    known.every(([key, isValid]) => isValid(found.get(key)))
  );
};

/** A field for one of a few words. */
export const choice = (
  key: string,
  label: string,
  options: string[],
  optionLabels: Record<string, string>
): PrimitiveField => ({
  key,
  label,
  shape: "enum",
  section: "appearance",
  options,
  optionLabels,
});

/** A text of the user. One line is enough, unless there is a line break to keep. */
const part = (key: string, label: string, value: string): EntityValueField => ({
  field: {
    key,
    label,
    shape: /[\r\n]/.test(value) ? "text" : "string",
    section: "appearance",
    maxLength: MAX_PART_LENGTH,
  },
  value,
});

/** The settings of an entity in a text, each with its value, in the order they are shown. */
export const entityValueFields = ({
  decimals,
  unit,
  before,
  after,
}: EntityBinding): EntityValueField[] => {
  const text = strings.entityValue;
  const auto = text.asReported;
  const units = { auto, none: text.noUnit, [OWN_UNIT]: text.own };
  const own = typeof unit === "string" ? undefined : unit.text;
  return [
    {
      field: choice("decimals", text.decimals, DECIMALS, { auto }),
      value: String(decimals),
    },
    {
      field: choice("unit", text.unit, Object.keys(units), units),
      value: typeof unit === "string" ? unit : OWN_UNIT,
    },
    ...(own === undefined ? [] : [part("ownUnit", text.ownUnit, own)]),
    part("before", text.before, before),
    part("after", text.after, after),
  ];
};

const withUnit = (
  binding: EntityBinding,
  chosen: string,
  reportedUnit: string
): EntityBinding => {
  if (chosen === "auto" || chosen === "none") {
    return { ...binding, unit: chosen };
  }
  const hasOwn = typeof binding.unit !== "string";
  const text = shortText(reportedUnit.replaceAll("\0", ""), MAX_PART_LENGTH);
  return hasOwn ? binding : { ...binding, unit: { text } };
};

/**
 * Puts a new value of one of the fields in the binding. An own unit starts as the one the
 * entity has, so that nothing changes until the user edits it.
 */
export const withEntityValue = (
  binding: EntityBinding,
  key: string,
  value: string,
  reportedUnit = ""
): EntityBinding => {
  switch (key) {
    case "decimals":
      return {
        ...binding,
        decimals: value === "auto" ? "auto" : Number(value),
      };
    case "unit":
      return withUnit(binding, value, reportedUnit);
    case "ownUnit":
      return { ...binding, unit: { text: value } };
    case "before":
    case "after":
      return { ...binding, [key]: value };
    default:
      return binding;
  }
};

/** Text of a template that is drawn as it is written, whatever is in it. */
const plainText = (text: string): string =>
  text.includes("{") ? `{{ ${quoted(text)} }}` : text;

/**
 * The template a field starts with that shows an entity: its state as it is reported, with
 * the same unit and texts. The user goes on from there, so it is kept easy to read and
 * leaves out the decimals.
 */
export const entityTemplate = ({
  entity,
  unit,
  before,
  after,
}: EntityBinding): string => {
  const settings = unit === "auto" ? ", rounded=False, with_unit=True" : "";
  const state = `{{ states(${quoted(entity)}${settings}) }}`;
  const own = typeof unit === "string" || !unit.text ? "" : ` ${unit.text}`;
  return plainText(before) + state + plainText(own + after);
};
