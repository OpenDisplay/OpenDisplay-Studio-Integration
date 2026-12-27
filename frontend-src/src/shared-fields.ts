import { offersFillShades } from "./dithering";
import { primitiveFields } from "./item-fields";
import { resolveLimit } from "./primitives";
import { sameValue } from "./section-defaults";
import { findItem } from "./tree";
import type {
  Dashboard,
  FieldShape,
  PrimitiveDefinition,
  PrimitiveField,
  PrimitiveItem,
  StudioItem,
  WidgetConfig,
  WidgetDefinition,
  WidgetItem,
} from "./types";
import { shownOptions, widgetFieldAsPrimitive } from "./widget-fields";

/** The settings that all elements of a selection have, so that they can be changed at once. */

/** Where an element stores a shared setting. */
export interface FieldTarget {
  itemId: string;
  key: string;
  /** What the element has when the setting is cleared. */
  ownDefault: unknown;
}

export interface SharedField {
  /** The field for all of them: its key is the name they share, its limits are the narrowest. */
  field: PrimitiveField;
  /** What those that can be changed have in common; `undefined` if they differ. */
  value: unknown;
  /** Whether an element has another value, or gets its value from a template or a rule. */
  isMixed: boolean;
  /** How many elements that are not locked get their value from a template or a rule. */
  drivenCount: number;
  /** The elements that a new value is for. */
  targets: FieldTarget[];
  offersShades: boolean;
}

export interface SharedSettings {
  fields: SharedField[];
  lockedCount: number;
}

interface SharingScene {
  dashboard: Dashboard;
  primitives: PrimitiveDefinition[];
  definitionOf: (widget: WidgetConfig) => WidgetDefinition | undefined;
}

/** One setting of one element. */
interface OwnField {
  item: StudioItem;
  /** The same for fields that mean the same, whatever their keys are. */
  name: string;
  field: PrimitiveField;
  value: unknown;
  isDriven: boolean;
}

/** The others are texts, entities, pictures and lists, which each element has for itself. */
const SHARED_SHAPES: ReadonlySet<FieldShape> = new Set([
  "number",
  "boolean",
  "enum",
  "flags",
  "color",
  "font",
]);

const ownPrimitiveFields = (
  item: PrimitiveItem,
  { primitives }: SharingScene
): OwnField[] => {
  const values: Record<string, unknown> = { ...item.primitive };
  const driven = { ...item.expressions, ...item.bindings };
  return primitiveFields(item, primitives, "appearance").map((field) => ({
    item,
    name: field.sharedAs ?? field.key,
    field,
    value: values[field.key],
    isDriven: field.key in driven,
  }));
};

const ownOptions = (
  item: WidgetItem,
  { dashboard, definitionOf }: SharingScene
): OwnField[] => {
  const { options } = item.widget;
  const sections = definitionOf(item.widget)?.options ?? [];
  const shown = shownOptions(sections, options, dashboard.timeFormat);
  return sections.flatMap((section) =>
    section.fields.flatMap((option) => {
      const field = widgetFieldAsPrimitive(option);
      if (!field || !shown.has(option.key)) return [];
      const { key } = option;
      return [{ item, name: key, field, value: options[key], isDriven: false }];
    })
  );
};

const ownFields = (item: StudioItem, scene: SharingScene): OwnField[] => {
  if (item.kind === "container") return [];
  const fields =
    item.kind === "widget"
      ? ownOptions(item, scene)
      : ownPrimitiveFields(item, scene);
  return fields.filter(({ field }) => SHARED_SHAPES.has(field.shape));
};

const areAlike = (values: unknown[]): boolean =>
  values.every((value) => sameValue(value, values[0]));

/**
 * Whether fields of one name can have one control. The packages of Inklets share no list of names,
 * so there the labels have to be the same as well: "Show time" is not always the same time.
 */
const haveOneMeaning = (own: OwnField[]): boolean =>
  areAlike(
    own.map(({ field: { shape, unit, options } }) => [shape, unit, options])
  ) &&
  areAlike(
    own.flatMap(({ item, field }) =>
      item.kind === "widget" ? [[field.label, field.optionLabels]] : []
    )
  );

/** The field that stands for all of them and accepts only what each of them accepts. */
const commonField = (
  name: string,
  fields: PrimitiveField[],
  display: Dashboard["display"]
): PrimitiveField => {
  const lowest = fields.map(({ min }) => resolveLimit(min, display, -Infinity));
  const highest = fields.map(({ max }) => resolveLimit(max, display, Infinity));
  const nothing = areAlike(fields.map(({ emptyLabel }) => emptyLabel));
  return {
    ...fields[0],
    key: name,
    // Each element has its own, in `FieldTarget`.
    default: undefined,
    min: Math.max(...lowest),
    max: Math.min(...highest),
    decimal: fields.every(({ decimal }) => decimal),
    optional: fields.every(({ optional }) => optional),
    nullable: nothing && fields.every(({ nullable }) => nullable),
    advanced: fields.every(({ advanced }) => advanced),
  };
};

const sharedField = (own: OwnField[], scene: SharingScene): SharedField => {
  const unlocked = own.filter(({ item }) => !item.locked);
  const free = unlocked.filter(({ isDriven }) => !isDriven);
  const values = (free.length > 0 ? free : own).map(({ value }) => value);
  return {
    field: commonField(
      own[0].name,
      own.map(({ field }) => field),
      scene.dashboard.display
    ),
    offersShades:
      free.length > 0 &&
      free.every(({ item, field }) => offersFillShades(item, field, scene)),
    value: areAlike(values) ? values[0] : undefined,
    isMixed:
      own.some(({ isDriven }) => isDriven) ||
      !areAlike(own.map(({ value }) => value)),
    drivenCount: unlocked.length - free.length,
    targets: free.map(({ item, field }) => ({
      itemId: item.id,
      key: field.key,
      ownDefault: field.optional ? null : field.default,
    })),
  };
};

const hasRoom = ({ field: { min, max } }: SharedField): boolean =>
  Number(min) <= Number(max);

/**
 * The settings that all elements with these ids have, in the order of the first one. An element has
 * its place, size and turn, its text and its sources for itself, so they are not among them.
 */
export const sharedSettings = (
  scene: SharingScene,
  ids: string[]
): SharedSettings => {
  const { items } = scene.dashboard;
  const chosen = ids.flatMap((id) => findItem(items, id) ?? []);
  const lockedCount = chosen.filter(({ locked }) => locked).length;
  if (chosen.length < 2) return { fields: [], lockedCount };
  const [first, ...others] = chosen.map((item) => ownFields(item, scene));
  const fields = first
    .map((own) => [
      own,
      ...others.flatMap(
        (fieldsOfOne) => fieldsOfOne.find(({ name }) => name === own.name) ?? []
      ),
    ])
    .filter((own) => own.length === chosen.length && haveOneMeaning(own))
    .map((own) => sharedField(own, scene))
    .filter(hasRoom);
  return { fields, lockedCount };
};
