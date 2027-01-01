import { VISIBLE_KEY } from "./expressions";
import { isBoxPrimitive } from "./primitive-shape";
import { definitionFor } from "./item-fields";
import { RESIZE_HANDLES, type ResizeHandle } from "./resize";
import { ROTATION_KEY } from "./rotation";
import { hasTextBox } from "./text-box";
import { isAutomatic, isContainer } from "./tree";
import { isQuarterTurn } from "./turned-space";
import type {
  ContainerItem,
  PrimitiveDefinition,
  PrimitiveItem,
  StudioItem,
} from "./types";

/** What an item's expressions stop the user from doing with the mouse. */
export interface ItemLocks {
  /** The expression-driven fields that pin the item: moving it would overwrite them. */
  position: string[];
  /** Handles whose drag would overwrite an expression-driven field. */
  handles: ResizeHandle[];
  /** Elements in a group whose position or size an expression drives, so it cannot be scaled. */
  scalingBlockedBy: string[];
}

const FREE: ItemLocks = { position: [], handles: [], scalingBlockedBy: [] };

type Axis = "x" | "y";
const TEXTS = ["text", "multiline"];
/** What the squares of a text with a box write, or go by: the anchor says what moves. */
const TEXT_BOX = ["x", "y", "anchor", "max_width", "fit_height"];
/** What scaling a group writes in it as well. */
const TEXT_SIZES = ["size", "min_size"];

/** The field a west/east or north/south handle writes; a flipped box swaps its ends. */
const edgeKey = (
  item: PrimitiveItem,
  axis: Axis,
  edge: "start" | "end"
): string => {
  const primitive = item.primitive;
  if (!isBoxPrimitive(primitive)) return axis;
  const flipped =
    axis === "x"
      ? primitive.x_start > primitive.x_end
      : primitive.y_start > primitive.y_end;
  const first = edge === "start" ? !flipped : flipped;
  return `${axis}_${first ? "start" : "end"}`;
};

const handleKeys = (item: PrimitiveItem, handle: ResizeHandle): string[] => [
  ...(handle.includes("w") ? [edgeKey(item, "x", "start")] : []),
  ...(handle.includes("e") ? [edgeKey(item, "x", "end")] : []),
  ...(handle.includes("n") ? [edgeKey(item, "y", "start")] : []),
  ...(handle.includes("s") ? [edgeKey(item, "y", "end")] : []),
];

const isCornerGeometry = (definition: PrimitiveDefinition): boolean =>
  definition.geometry === "box" || definition.geometry === "line";

const primitiveLocks = (
  item: PrimitiveItem,
  definition: PrimitiveDefinition
): ItemLocks => {
  const expressed = new Set(Object.keys(item.expressions ?? {}));
  expressed.delete(VISIBLE_KEY);
  // A turn is not part of the geometry the handles write, so an expression for it
  // locks neither moving nor resizing.
  const layout = definition.fields.filter(
    (field) =>
      field.section === "layout" &&
      field.key !== ROTATION_KEY &&
      expressed.has(field.key)
  );
  // The points of a polygon are its position: a template for them pins it.
  const pinned = definition.fields.filter(
    (field) => field.shape === "points" && expressed.has(field.key)
  );
  const position = [
    ...layout.filter((field) => field.shape === "coordinate"),
    ...pinned,
  ].map((field) => field.key);
  if (!isCornerGeometry(definition)) {
    // Every other shape has size fields (a size, a radius, a module size) that any handle writes.
    const sized = hasTextBox(item.primitive)
      ? TEXT_BOX.some((key) => expressed.has(key))
      : layout.some((field) => field.shape !== "coordinate");
    const scaled = sized || pinned.length > 0;
    return {
      position,
      handles: scaled ? [...RESIZE_HANDLES] : [],
      scalingBlockedBy: [],
    };
  }
  return {
    position,
    handles: RESIZE_HANDLES.filter((handle) =>
      handleKeys(item, handle).some((key) => expressed.has(key))
    ),
    scalingBlockedBy: [],
  };
};

/** Whether an element's position or size is driven by an expression. */
export const drivesGeometry = (
  item: StudioItem,
  definitions: PrimitiveDefinition[]
): boolean => {
  const locks = itemLocks(item, definitions);
  return locks.position.length > 0 || locks.handles.length > 0;
};

/**
 * Whether something turned by `degrees` has squares. Any number of it can change with its size,
 * so none may come from a template. Only the picture knows the middle of a text without a box.
 */
export const hasTurnedSquares = (
  item: StudioItem,
  degrees: number,
  definitions: PrimitiveDefinition[]
): boolean =>
  isQuarterTurn(degrees) &&
  !(
    item.kind === "primitive" &&
    TEXTS.includes(item.primitive.type) &&
    !hasTextBox(item.primitive)
  ) &&
  !drivesGeometry(item, definitions);

/** Whether a template drives the letters of a text with a box; its own squares leave them. */
const drivesLetters = (item: StudioItem): boolean =>
  item.kind === "primitive" &&
  hasTextBox(item.primitive) &&
  TEXT_SIZES.some((key) => item.expressions?.[key] !== undefined);

/** Every element that scaling a group rewrites; a layout in it arranges its own again. */
const scaledItems = (items: StudioItem[]): StudioItem[] =>
  items.flatMap((item) => {
    if (!isContainer(item)) return [item];
    return isAutomatic(item) ? [] : scaledItems(item.children);
  });

/**
 * A group is scaled by resizing it, which rewrites every position and size in it: an
 * expression-driven one would be overwritten, so the group cannot be resized.
 */
const groupLocks = (
  group: ContainerItem,
  definitions: PrimitiveDefinition[]
): ItemLocks => {
  const blockers = scaledItems(group.children).filter(
    (item) => drivesGeometry(item, definitions) || drivesLetters(item)
  );
  return {
    position: [],
    handles: blockers.length > 0 ? [...RESIZE_HANDLES] : [],
    scalingBlockedBy: blockers.map((item) => item.name),
  };
};

/**
 * What the mouse may not do to an item because a field is driven by an expression.
 * Position pins block moving; a size field blocks only the handles that would write it.
 * Fields outside the geometry, such as a colour or a progress value, lock nothing.
 */
export const itemLocks = (
  item: StudioItem,
  definitions: PrimitiveDefinition[]
): ItemLocks => {
  if (item.kind === "container") {
    return item.grouped ? groupLocks(item, definitions) : FREE;
  }
  if (item.kind !== "primitive") return FREE;
  const definition = definitionFor(item, definitions);
  return definition ? primitiveLocks(item, definition) : FREE;
};
