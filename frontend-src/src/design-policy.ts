import type { CommandId } from "./commands";
import { isChildRule } from "./misplaced-rules";
import { isAutomatic, isContainer, isGroup, locate, withOffsets } from "./tree";
import type { ItemBounds, StudioItem } from "./types";

/**
 * What the properties panel changes of an element: where it is, its place in the container
 * around it, its size, its other layout fields, how it arranges its own elements, and what it
 * asks of the container that arranges it, such as a width (`request`).
 */
const FIELD_EDITS = [
  "place",
  "align",
  "size",
  "fields",
  "rules",
  "request",
] as const;
export type FieldEdit = (typeof FIELD_EDITS)[number];
/**
 * Everything else that can change a layout: moving (`drag`) and resizing (`resize`) on the
 * canvas, its round handle (`turn`), another order or container in the tree (`structure`), and
 * the commands.
 */
type Operation =
  CommandId | FieldEdit | "drag" | "resize" | "turn" | "structure";

export interface DesignPolicy {
  allows(operation: Operation, ids: string[]): boolean;
  withoutFrame(id: string): boolean;
  /** Whether an element is directly in an automatic container, where its order is its place. */
  isInOrder(id: string): boolean;
  /**
   * Whether an automatic container at any depth above it decides where an element is. Then it
   * does not follow the pointer, and a new place shows once the backend has drawn it.
   */
  isArranged(id: string): boolean;
  /** Whether an element is not in an automatic layout, and has none in it. */
  isAbsolute(id: string): boolean;
  /** Whether something that these elements usually allow is off because of a turn. */
  isHeldByRotation(ids: string[]): boolean;
}

/** What changes no place that is stored: a layout makes room, or closes the gap. */
const independentOfGeometry = new Set<Operation>([
  "copy",
  "cut",
  "paste",
  "paste-here",
  "duplicate",
  "delete-item",
  "rename",
  "toggle-hidden",
  "toggle-locked",
  "enter-group",
  "exit-group",
  // The group stands where the Inklet was, whatever arranges it.
  "convert-widget",
  "save-template",
  "export-group",
  "insert-group",
  "rename-template",
  "export-template",
  "delete-template",
  "undo",
  "redo",
  "deselect",
  "select-all",
  // Who takes part is decided for each element (`match-size.ts`).
  "match-width",
  "match-height",
  // The same for `turn-items.ts`.
  "turn-right",
  "save",
  "toggle-code",
  "try-display",
  "zoom-in",
  "zoom-out",
  "zoom-reset",
  "show-shortcuts",
]);

/** What gives an element another place among those beside it. */
const reordering = new Set<Operation>([
  "structure",
  "bring-to-front",
  "send-to-back",
  "move-up",
  "move-down",
]);

/** The arrow keys, which move an element in the order when that is what places it. */
const steps = new Set<Operation>([
  "nudge-left",
  "nudge-right",
  "nudge-up",
  "nudge-down",
]);

/** What moves an element by pixels with the keyboard, as dragging does with the pointer. */
const nudges = new Set<Operation>([
  ...steps,
  "nudge-left-snap",
  "nudge-right-snap",
  "nudge-up-snap",
  "nudge-down-snap",
]);

/** What moves elements together, and so needs the same turn around all of them. */
const movingTogether = new Set<Operation>([
  "drag",
  ...nudges,
  "align-left",
  "align-center",
  "align-right",
  "align-top",
  "align-middle",
  "align-bottom",
  "distribute-horizontal",
  "distribute-vertical",
]);

/** What does not work yet with what an automatic layout in something turned has placed. */
const waitingInLayouts = new Set<Operation>([
  ...movingTogether,
  "resize",
  "align",
]);

/**
 * What does not work yet with what is in something turned, at any depth. Each step of 19.7c takes
 * something out here, and the reason that the user is told goes with the last of it.
 */
const waitingInside = new Set<Operation>([
  "copy",
  "cut",
  "save-template",
  "export-group",
]);

const isFieldEdit = (operation: Operation): operation is FieldEdit =>
  FIELD_EDITS.some((edit) => edit === operation);

const STORED_EDITS: Record<string, FieldEdit> = {
  x: "place",
  y: "place",
  x_start: "place",
  y_start: "place",
  x_end: "place",
  y_end: "place",
  points: "place",
  rotation: "place",
  width: "size",
  height: "size",
};

/** What a field in the layout section of the properties panel changes. */
export const fieldEdit = (key: string): FieldEdit =>
  STORED_EDITS[key] ?? "fields";

/** What a layout rule changes: the elements in the container, or the container around it. */
export const ruleEdit = (key: string): FieldEdit =>
  isChildRule(key) ? "request" : "rules";

/**
 * What can be done with each element. The outermost automatic container is placed by its own
 * stored numbers, also inside an absolute container. It is moved and resized like any other
 * element, and so is what is around it; only one in an absolute container that a layout has
 * placed is resized in the panel alone. The elements in it go to another place and ask for
 * another size one at a time (`layout-resize.ts`).
 */
export const designPolicy = (
  items: StudioItem[],
  bounds?: Record<string, ItemBounds>,
  matchesPreview: () => boolean = () => true
): DesignPolicy => {
  const protectedIds = new Set<string>();
  const arrangedIds = new Set<string>();
  const inOrder = new Set<string>();
  /** Being locked keeps an element in its place, also when the order decides that. */
  const fixed = new Set<string>();
  const missing = new Set<string>();
  const turnedBy = new Map<string, string>();
  const refused: Record<FieldEdit, Set<string>> = {
    place: new Set(),
    align: new Set(),
    size: new Set(),
    fields: new Set(),
    rules: new Set(),
    request: new Set(),
  };
  let current: boolean | undefined;
  const placed = withOffsets(items);
  for (const {
    item,
    parent,
    arranged,
    turnedBy: turning,
    concealed,
  } of placed.reverse()) {
    if (turning) turnedBy.set(item.id, turning);
    const automatic = isAutomatic(item);
    if (arranged) arrangedIds.add(item.id);
    if (arranged || automatic) {
      protectedIds.add(item.id);
      if (concealed) {
        missing.add(item.id);
      } else if (arranged && bounds && !bounds[item.id]) {
        // The picture of an element that was just added is still on its way.
        current ??= matchesPreview();
        if (current) missing.add(item.id);
      }
    }
    if (protectedIds.has(item.id) && parent) protectedIds.add(parent.id);

    const isPlacedByParent = parent !== undefined && isAutomatic(parent);
    if (isPlacedByParent) {
      inOrder.add(item.id);
      if (item.locked) fixed.add(item.id);
    }
    if (isPlacedByParent || (arranged && !automatic)) {
      refused.place.add(item.id);
      refused.size.add(item.id);
      // In an absolute container inside an automatic one, nothing can be changed yet.
      if (!isPlacedByParent) refused.fields.add(item.id);
    }
    if (!isPlacedByParent) refused.request.add(item.id);
    // The stored size of a container around it is not the size it has on the display.
    if (arranged) refused.align.add(item.id);
    // A group scales its elements, so it cannot arrange them too.
    if (!isContainer(item) || isGroup(item)) refused.rules.add(item.id);
  }

  const isArranged = (id: string): boolean => arrangedIds.has(id);
  const isAbsolute = (id: string): boolean => !protectedIds.has(id);
  const canDrag = (ids: string[]): boolean => {
    if (!ids.some(isArranged)) return true;
    // Without a frame there is nothing on the canvas to take hold of.
    const isHeld = (id: string): boolean => fixed.has(id) || missing.has(id);
    return ids.length === 1 && !ids.some(isHeld);
  };
  const isWaiting = (operation: Operation, ids: string[]): boolean => {
    if (!ids.some((id) => turnedBy.has(id))) return false;
    const isInLayout = ids.some((id) => turnedBy.has(id) && isArranged(id));
    if (isInLayout && waitingInLayouts.has(operation)) return true;
    const isMixed = new Set(ids.map((id) => turnedBy.get(id))).size > 1;
    if (isMixed && movingTogether.has(operation)) return true;
    return waitingInside.has(operation);
  };
  const canResize = (id: string): boolean =>
    inOrder.has(id) ? !fixed.has(id) && !missing.has(id) : !isArranged(id);
  return {
    withoutFrame: (id) => missing.has(id),
    isInOrder: (id) => inOrder.has(id),
    isArranged,
    isAbsolute,
    isHeldByRotation: (ids) => ids.some((id) => turnedBy.has(id)),
    allows(operation, ids) {
      if (isWaiting(operation, ids)) return false;
      if (isFieldEdit(operation)) {
        return ids.every((id) => !refused[operation].has(id));
      }
      if (independentOfGeometry.has(operation)) return true;
      const isSteppingInOrder =
        steps.has(operation) &&
        ids.length > 0 &&
        ids.every((id) => inOrder.has(id));
      if (reordering.has(operation) || isSteppingInOrder) {
        return ids.every((id) => !fixed.has(id));
      }
      if (operation === "drag") return canDrag(ids);
      if (operation === "resize" || operation === "turn") {
        return ids.every(canResize);
      }
      if (nudges.has(operation)) return !ids.some(isArranged);
      return ids.every(isAbsolute);
    },
  };
};

/** Beside a row, the destination is its parent. Dropping inside uses the row itself. */
export const layerDestination = (
  items: StudioItem[],
  id: string,
  edge: "inside" | "before" | "after"
): string | undefined =>
  edge === "inside" ? id : locate(items, id)?.parent?.id;
