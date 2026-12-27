import { PALETTE_COLORS } from "./display-profiles";
import { UNCHANGED, valueFromForm } from "./field-codecs";
import { isBoxPrimitive, primitiveBounds } from "./primitive-shape";
import { positionRange, resolveLimit, sizeLimit } from "./primitives";
import { hasStoredLimits, MAX_WIDGET_PADDING } from "./stored-limits";
import { strings } from "./strings";
import { isBoxedText } from "./text-box";
import type {
  Dashboard,
  HaFormSchema,
  ItemBounds,
  PaletteId,
  PrimitiveDefinition,
  PrimitiveField,
  PrimitiveItem,
  StudioItem,
  WidgetItem,
} from "./types";

/** One numeric layout input of the inspector. */
export interface LayoutField {
  label: string;
  key: string;
  /** Nothing if the primitive leaves it unset. */
  value: number | null;
  min: number;
  max: number;
  /** The field is one the primitive stores itself, so it can be an expression. */
  stored: boolean;
  /** The number may have a fraction; otherwise it is rounded to a whole one. */
  decimal: boolean;
  /** Shown behind the number; a count has none. */
  unit: string;
  /** What an emptied input does, where it is not the lowest value. */
  whenEmpty?: "unset" | "kept";
}

/** The layout inputs of an item: a grid of position/size fields plus any that sit below it. */
export interface LayoutFields {
  grid: LayoutField[];
  extra: LayoutField[];
}

const NO_FIELDS: LayoutFields = { grid: [], extra: [] };
const TRANSPARENT = "transparent";

/** The definition of a primitive item, if the backend offers that type. */
export const definitionFor = (
  item: PrimitiveItem,
  definitions: PrimitiveDefinition[]
): PrimitiveDefinition | undefined =>
  definitions.find((definition) => definition.type === item.primitive.type);

/** A layout input; derived ones (a box's width, a widget's frame) are not stored fields. */
const layoutField = (
  label: string,
  key: string,
  value: number | null,
  min: number,
  max: number,
  stored = false,
  { decimal = false, unit = "px" } = {}
): LayoutField => ({ label, key, value, min, max, stored, decimal, unit });

/** The step buttons stop at the limits, which are those of `setItemNumber`. */
const boxFields = (
  item: StudioItem,
  { x, y, width, height }: ItemBounds,
  { display, items }: Dashboard
): LayoutField[] => {
  const labels = strings.fields;
  const isStored = hasStoredLimits(items, item);
  const place = (extent: number): [number, number] => {
    if (isStored) return positionRange(extent);
    return [item.kind === "container" ? -extent : 0, extent];
  };
  const longest = (extent: number): number =>
    isStored ? sizeLimit(extent) : extent;
  return [
    layoutField(labels.x, "x", x, ...place(display.width)),
    layoutField(labels.y, "y", y, ...place(display.height)),
    layoutField(labels.width, "width", width, 1, longest(display.width)),
    layoutField(labels.height, "height", height, 1, longest(display.height)),
  ];
};

const widgetLayoutFields = (
  item: WidgetItem,
  dashboard: Dashboard
): LayoutFields => ({
  grid: boxFields(item, item.frame, dashboard),
  extra: [
    layoutField(
      strings.fields.innerPadding,
      "padding",
      item.layout.padding,
      0,
      MAX_WIDGET_PADDING
    ),
  ],
});

/** A box or line is edited as left, top, width and height, whichever way it was drawn. */
const cornerLayoutFields = (
  item: PrimitiveItem,
  dashboard: Dashboard
): LayoutFields => {
  const primitive = item.primitive;
  if (!isBoxPrimitive(primitive)) {
    return NO_FIELDS;
  }
  return {
    grid: boxFields(item, primitiveBounds(primitive), dashboard),
    extra: [],
  };
};

const storedLayoutField = (
  field: PrimitiveField,
  values: Record<string, unknown>,
  display: Dashboard["display"],
  isStored: boolean
): LayoutField => {
  const coordinateLimit = field.axis === "x" ? display.width : display.height;
  const isCoordinate = field.shape === "coordinate";
  const [first, last] = isStored
    ? positionRange(coordinateLimit)
    : [0, coordinateLimit];
  const value = values[field.key] ?? null;
  return layoutField(
    field.label,
    field.key,
    value === null ? null : Number(value),
    isCoordinate ? first : resolveLimit(field.min, display, 0),
    isCoordinate ? last : resolveLimit(field.max, display, coordinateLimit),
    true,
    {
      decimal: field.decimal,
      unit: isCoordinate ? "px" : (field.unit ?? ""),
    }
  );
};

const isNumeric = (field: PrimitiveField): boolean =>
  field.shape === "coordinate" || field.shape === "number";

/**
 * Whether a number sits in the grid of pixel inputs. One that may be left unset (a turn)
 * has to show that it is, which the grid cannot, so it is a value field instead.
 */
const isGridField = (field: PrimitiveField): boolean =>
  isNumeric(field) && !field.optional;

/** The width of the box of a text that shrinks, or its wrap width without one. */
const WIDTH_KEY = "max_width";
const HEIGHT_KEY = "fit_height";

type BoxNumber = [string, string, LayoutField["whenEmpty"]];

/** The numbers of a text that shrinks to its box, whose names differ from those without one. */
const boxNumbers = (): BoxNumber[] => [
  [WIDTH_KEY, strings.fields.boxWidth, "unset"],
  // Without a height there is no box, and only the switch takes that away.
  [HEIGHT_KEY, strings.fields.boxHeight, "kept"],
  ["size", strings.fields.largestSize, "kept"],
  ["min_size", strings.fields.smallestSize, "unset"],
];

/** Whether an element can shrink to a box of its own. */
export const canShrink = (
  item: StudioItem,
  definitions: PrimitiveDefinition[]
): item is PrimitiveItem =>
  item.kind === "primitive" &&
  Boolean(
    definitionFor(item, definitions)?.fields.some(
      ({ key }) => key === HEIGHT_KEY
    )
  );

/** The layout fields a primitive stores itself, straight from its definition. */
const storedLayoutFields = (
  item: PrimitiveItem,
  definition: PrimitiveDefinition,
  dashboard: Dashboard
): LayoutFields => {
  const values: Record<string, unknown> = { ...item.primitive };
  const isStored = hasStoredLimits(dashboard.items, item);
  const numberOf = (field: PrimitiveField): LayoutField =>
    storedLayoutField(field, values, dashboard.display, isStored);
  const numbers = definition.fields.filter(
    (field) => field.section === "layout" && isGridField(field)
  );
  if (!isBoxedText(item)) return { grid: numbers.map(numberOf), extra: [] };
  // A line each: their names leave no room for a number in half of one.
  const extra = boxNumbers().flatMap(([key, label, whenEmpty]) => {
    const field = definition.fields.find((known) => known.key === key);
    return field ? [{ ...numberOf(field), label, whenEmpty }] : [];
  });
  const places = numbers.filter(({ shape }) => shape === "coordinate");
  return { grid: places.map(numberOf), extra };
};

const isCornerGeometry = (definition: PrimitiveDefinition): boolean =>
  definition.geometry === "box" || definition.geometry === "line";

/** Whether a box or line can also be edited by its corners, where each may be an expression. */
export const hasCornerFields = (
  item: StudioItem,
  definitions: PrimitiveDefinition[]
): boolean => {
  if (item.kind !== "primitive") return false;
  const definition = definitionFor(item, definitions);
  return definition !== undefined && isCornerGeometry(definition);
};

/**
 * The numeric layout fields the inspector shows for an item, from its definition. A box
 * or line shows left, top, width and height, or with `corners` the four stored corners.
 */
export const layoutFields = (
  item: StudioItem,
  dashboard: Dashboard,
  definitions: PrimitiveDefinition[],
  corners = false
): LayoutFields => {
  if (item.kind === "widget") {
    return widgetLayoutFields(item, dashboard);
  }
  if (item.kind === "container") {
    return { grid: boxFields(item, item, dashboard), extra: [] };
  }
  const definition = definitionFor(item, definitions);
  if (!definition) {
    return NO_FIELDS;
  }
  return isCornerGeometry(definition) && !corners
    ? cornerLayoutFields(item, dashboard)
    : storedLayoutFields(item, definition, dashboard);
};

/** The `ha-form` selector of a nested field, which the object selector lists by key. */
const nestedFields = (
  field: PrimitiveField,
  colors: string[]
): Record<string, unknown> =>
  Object.fromEntries(
    (field.nested ?? []).map((child) => [
      child.key,
      { label: child.label, selector: formSelector(child, colors) },
    ])
  );

/** The options of an `ha-form` select, with a label where a value has a name of its own. */
const selectOptions = (
  field: PrimitiveField
): Array<string | { value: string; label: string }> =>
  (field.options ?? []).map((value) => {
    const label = field.optionLabels?.[value];
    return label === undefined ? value : { value, label };
  });

const formSelector = (
  field: PrimitiveField,
  colors: string[]
): Record<string, unknown> => {
  switch (field.shape) {
    case "boolean":
      return { boolean: {} };
    case "enum":
      return { select: { options: selectOptions(field) } };
    case "flags":
      return { select: { options: field.options ?? [], multiple: true } };
    case "font":
      return { select: { options: field.options ?? [], custom_value: true } };
    case "color":
      return {
        select: {
          options: field.nullable ? [TRANSPARENT, ...colors] : colors,
        },
      };
    case "number":
      return {
        number: {
          min: typeof field.min === "number" ? field.min : undefined,
          max: typeof field.max === "number" ? field.max : undefined,
          step: field.decimal ? "any" : undefined,
          mode: field.decimal ? "box" : undefined,
        },
      };
    case "entity":
      return { entity: {} };
    case "points":
    case "icons":
      return { text: { multiline: true } };
    case "object":
      return { object: { fields: nestedFields(field, colors) } };
    case "objects":
      return {
        object: {
          multiple: true,
          label_field: field.nested?.[0]?.key,
          fields: nestedFields(field, colors),
        },
      };
    default:
      return { text: {} };
  }
};

/** The `ha-form` entry for a nested field, whose structure Home Assistant edits. */
export const fieldFormSchema = (
  field: PrimitiveField,
  palette: PaletteId
): HaFormSchema => ({
  name: field.key,
  label: field.label,
  selector: formSelector(field, [...PALETTE_COLORS[palette], "accent"]),
});

/**
 * The fields of a primitive the panel shows as controls of their own, from its definition.
 * Numbers in the layout section have inputs in the layout grid; anything else in that
 * section, such as the anchor, is listed with `layout`. Fields the backend fixes are left out,
 * and so are those that a dialog chooses, unless `withStudio` asks for them. The width of the box
 * of a text is with its layout.
 */
export const primitiveFields = (
  item: PrimitiveItem,
  definitions: PrimitiveDefinition[],
  section: PrimitiveField["section"],
  { withStudio = false } = {}
): PrimitiveField[] =>
  (definitionFor(item, definitions)?.fields ?? []).filter(
    (field) =>
      (field.visible !== false || (withStudio && field.studio)) &&
      field.section === section &&
      !(field.key === WIDTH_KEY && isBoxedText(item)) &&
      (section === "appearance" || !isGridField(field))
  );

/** Turn what the appearance form reports back into primitive values. */
export const primitiveValuesFromForm = (
  values: Record<string, unknown>,
  definition: PrimitiveDefinition | undefined
): Record<string, unknown> => {
  const result = { ...values };
  for (const field of definition?.fields ?? []) {
    if (!(field.key in result)) continue;
    const value = valueFromForm(field, result[field.key]);
    if (value === UNCHANGED) {
      delete result[field.key];
    } else {
      result[field.key] = value;
    }
  }
  return result;
};
