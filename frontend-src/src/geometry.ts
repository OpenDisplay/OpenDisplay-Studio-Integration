import { clamp, snap } from "./math";
import { resizeBounds, type ResizeHandle } from "./resize";
import {
  isResizable,
  primitiveConstraints,
  resizePrimitive,
  type ResizeConstraints,
} from "./primitive-resize";
import { itemBounds, translateItem } from "./item-box";
import { positionRange, sizeLimit } from "./primitives";
import { scaleChildren } from "./scale";
import { ownSeenBox, seenBoxOf, type PicturedTurns } from "./seen-places";
import { furthest, isStorable, wayBack } from "./stored-limits";
import { moveBack, ownTurn, resizedBox } from "./turned-resize";
import {
  ownRotation,
  seenFrom,
  storedStep,
  swapsSides,
  type Turn,
} from "./turned-space";
import type { Position } from "./rotation";
import type {
  Dashboard,
  ItemBounds,
  PrimitiveDefinition,
  StudioItem,
  WidgetDefinition,
} from "./types";

export { itemBounds, translateItem };

/** The editable area: the display minus its padding on every side. */
export const workingArea = (
  dashboard: Pick<Dashboard, "display">
): ItemBounds => {
  const padding = dashboard.display.padding;
  return {
    x: padding,
    y: padding,
    width: dashboard.display.width - padding * 2,
    height: dashboard.display.height - padding * 2,
  };
};

export const snapToGrid = (
  value: number,
  dashboard: Dashboard,
  enabled: boolean
): number =>
  enabled
    ? snap(value, dashboard.display.snapSize, dashboard.display.padding)
    : Math.round(value);

/** Makes an Inklet or a container no larger than the working area, as it is seen. */
const shrinkInto = (area: ItemBounds, item: StudioItem): void => {
  if (item.kind === "primitive") return;
  const box = item.kind === "widget" ? item.frame : item;
  const isAcross = swapsSides(ownRotation(item));
  box.width = Math.min(box.width, isAcross ? area.height : area.width);
  box.height = Math.min(box.height, isAcross ? area.width : area.height);
};

/**
 * Move an item back inside the working area as it is seen; Inklets and containers larger than
 * it are shrunk, and begin where they did.
 */
export const constrainItem = (
  item: StudioItem,
  dashboard: Pick<Dashboard, "display">,
  picture?: PicturedTurns
): void => {
  const area = workingArea(dashboard);
  const { x, y } = seenBoxOf(item, picture);
  shrinkInto(area, item);
  const bounds = seenBoxOf(item, picture);
  const dx =
    clamp(x, area.x, Math.max(area.x, area.x + area.width - bounds.width)) -
    bounds.x;
  const dy =
    clamp(y, area.y, Math.max(area.y, area.y + area.height - bounds.height)) -
    bounds.y;
  translateItem(item, dx, dy);
};

/** Moves an element back to where the backend accepts it, as far as it has to. */
export const keepInReach = (
  item: StudioItem,
  display: Dashboard["display"],
  definitions: PrimitiveDefinition[]
): void => {
  const { x, y } = wayBack(item, display, definitions);
  translateItem(item, x, y);
};

/**
 * Where the start of an item `size` long may lie along a side of the working area: from
 * its whole length before the edge to the far edge, so it can leave the display entirely
 * on either side. ODL has no clipping and the renderer draws what is in view.
 */
export const outwardRange = (
  start: number,
  length: number,
  size: number
): [number, number] => [start - size, start + length];

/**
 * Where an edge may go when an item is resized: as far as an element may reach beyond the
 * display, which is a whole side's length before it and after it, and never less than
 * where the item already is. Moving is as free, so resizing must not stop at the canvas.
 */
const reachableArea = (
  display: Dashboard["display"],
  bounds: ItemBounds
): ItemBounds => {
  const [minX, maxX] = positionRange(display.width);
  const [minY, maxY] = positionRange(display.height);
  const left = Math.min(minX, bounds.x);
  const top = Math.min(minY, bounds.y);
  const right = Math.max(maxX, bounds.x + bounds.width);
  const bottom = Math.max(maxY, bounds.y + bounds.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
};

export interface ResizeItemOptions {
  /**
   * Where the origin of the container the item is in lies on the display. The item's
   * coordinates are relative to it, while snapping and limits work on the display.
   */
  offset?: { x: number; y: number };
  snapEnabled: boolean;
  /** What the backend measured for this item, if it has rendered it. */
  measured?: ItemBounds;
  /** What the last picture says about turns, for a move. */
  picture?: PicturedTurns;
  /** The turns of the containers around the item when the drag began. */
  around?: Turn;
  /** The turn of its own that an element had when its resize as it is seen began. */
  turn?: Turn;
  /** Where the grid begins for that, in the upright space of the element. */
  gridOrigin?: Position;
  /** The primitive definitions, which say how each field scales inside a group. */
  definitions?: PrimitiveDefinition[];
  /** Smallest size a widget may take; comes from its definition. */
  minSize?: { width: number; height: number };
}

/** As far as the size limits let any edge go, so that they alone decide. */
const unlimitedArea = (
  { width, height }: Dashboard["display"],
  bounds: ItemBounds
): ItemBounds => ({
  x: bounds.x - sizeLimit(width),
  y: bounds.y - sizeLimit(height),
  width: bounds.width + 2 * sizeLimit(width),
  height: bounds.height + 2 * sizeLimit(height),
});

const DEFAULT_WIDGET_MIN_SIZE = { width: 60, height: 48 };

/** The smallest size of an Inklet, which its package gives. */
export const packageMinSize = (
  item: StudioItem,
  widgets: WidgetDefinition[]
): { width: number; height: number } | undefined => {
  if (item.kind !== "widget") return undefined;
  return widgets.find(({ id }) => id === item.widget.type)?.layout.minSize;
};

/** How small dragging a handle can make an item; `minSize` is that of its package. */
export const resizeConstraints = (
  item: StudioItem,
  minSize = DEFAULT_WIDGET_MIN_SIZE,
  measured?: ItemBounds
): ResizeConstraints => {
  if (item.kind === "widget") {
    return {
      minimumWidth: minSize.width,
      minimumHeight: minSize.height,
      intrinsicAspect: false,
    };
  }
  if (item.kind === "container") {
    return { minimumWidth: 8, minimumHeight: 8, intrinsicAspect: false };
  }
  return primitiveConstraints(item.primitive, measured);
};

const INTRINSIC_HANDLE: Partial<Record<ResizeHandle, ResizeHandle>> = {
  n: "ne",
  e: "se",
  s: "se",
  w: "sw",
};

/**
 * Resize an item in place from one handle; `dx` and `dy` are display pixels
 * since the gesture began.
 */
export const resizeItem = (
  item: StudioItem,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  shiftKey: boolean,
  dashboard: Dashboard,
  options: ResizeItemOptions
): void => {
  const before = itemBounds(item, options.measured);
  const { minimumWidth, minimumHeight, intrinsicAspect } = resizeConstraints(
    item,
    options.minSize,
    options.measured
  );
  const geometryHandle: ResizeHandle = intrinsicAspect
    ? (INTRINSIC_HANDLE[handle] ?? handle)
    : handle;
  // The place of a turned element changes once more, and `transformItem` checks where it ends.
  const areaFor = options.turn ? unlimitedArea : reachableArea;
  const requested = resizeBounds({
    bounds: before,
    handle: geometryHandle,
    deltaX: dx,
    deltaY: dy,
    minimumWidth,
    minimumHeight,
    area: areaFor(dashboard.display, before),
    snapOrigin: options.gridOrigin ?? workingArea(dashboard),
    maximumSize: {
      width: sizeLimit(dashboard.display.width),
      height: sizeLimit(dashboard.display.height),
    },
    preserveAspect: shiftKey || intrinsicAspect,
    snapSize: dashboard.display.snapSize,
    snapEnabled: options.snapEnabled,
  });

  if (item.kind === "widget") {
    item.frame = requested;
    return;
  }
  if (item.kind === "container") {
    Object.assign(item, {
      x: requested.x,
      y: requested.y,
      width: requested.width,
      height: requested.height,
    });
    if (item.grouped) {
      scaleChildren(
        item,
        requested.width / Math.max(1, before.width),
        requested.height / Math.max(1, before.height),
        options.definitions ?? [],
        dashboard.display
      );
    }
    return;
  }

  if (!isResizable(item.primitive)) return;
  resizePrimitive(item.primitive, {
    requested,
    before,
    handle: geometryHandle,
    measured: options.measured,
    displayWidth: dashboard.display.width,
    displayHeight: dashboard.display.height,
  });
};

/** What a pointer gesture does to the item under it. */
export type ItemGesture =
  | { mode: "move" }
  | { mode: "resize"; handle: ResizeHandle; shiftKey: boolean };

type IsAllowed = (x: number, y: number) => boolean;

/** Each side goes as far as it can. */
const furthestApart = (
  dx: number,
  dy: number,
  isAllowed: IsAllowed
): [number, number] => {
  const x = furthest(dx, (part) => isAllowed(part, 0));
  return [x, furthest(dy, (part) => isAllowed(x, part))];
};

/** With a fixed aspect the longer way decides the size, so both get shorter together. */
const furthestTogether = (
  dx: number,
  dy: number,
  isAllowed: IsAllowed
): [number, number] => {
  const longest = Math.max(1, Math.abs(dx), Math.abs(dy));
  const partOf = (part: number): [number, number] => [
    (dx * part) / longest,
    (dy * part) / longest,
  ];
  return partOf(furthest(longest, (part) => isAllowed(...partOf(part))));
};

/**
 * The item as it looks `dx`/`dy` display pixels into a gesture that started on `original`.
 * Locked items come back unchanged. Moves snap to the grid and stay inside the working area.
 * A resize stops where the backend would refuse the item or something in it.
 */
export const transformItem = (
  original: StudioItem,
  gesture: ItemGesture,
  dx: number,
  dy: number,
  dashboard: Dashboard,
  options: ResizeItemOptions
): StudioItem => {
  if (original.locked) return structuredClone(original);
  const offset = options.offset ?? { x: 0, y: 0 };
  const after = (x: number, y: number): StudioItem => {
    const item = structuredClone(original);
    translateItem(item, offset.x, offset.y);
    applyGesture(item, gesture, x, y, dashboard, options);
    translateItem(item, -offset.x, -offset.y);
    if (options.turn) {
      const box = resizedBox(original, item, options.measured, offset);
      const now = ownTurn(item, box, options.picture);
      const move = moveBack(options.turn, now);
      translateItem(item, move.x, move.y);
    }
    return item;
  };
  if (gesture.mode === "move") return after(dx, dy);
  const { display } = dashboard;
  const { definitions = [] } = options;
  const isAllowed = (x: number, y: number): boolean =>
    isStorable(after(x, y), display, definitions);
  // One that could not be saved before can still be made smaller, or larger.
  if (isAllowed(dx, dy) || !isStorable(original, display, definitions)) {
    return after(dx, dy);
  }
  const { shiftKey } = gesture;
  const { intrinsicAspect } = resizeConstraints(original);
  const [x, y] =
    shiftKey || intrinsicAspect
      ? furthestTogether(dx, dy, isAllowed)
      : furthestApart(dx, dy, isAllowed);
  // The grid can take an edge too far even without a move.
  return isAllowed(x, y) ? after(x, y) : structuredClone(original);
};

const applyGesture = (
  item: StudioItem,
  gesture: ItemGesture,
  dx: number,
  dy: number,
  dashboard: Dashboard,
  options: ResizeItemOptions
): void => {
  if (gesture.mode === "resize") {
    resizeItem(
      item,
      gesture.handle,
      dx,
      dy,
      gesture.shiftKey,
      dashboard,
      options
    );
    return;
  }
  const upright = itemBounds(item, options.measured);
  // The step is a whole number, and the same for the upright box.
  const own = ownSeenBox(item, upright, options.picture);
  const before = seenFrom(options.around, own);
  const area = workingArea(dashboard);
  const nextX = clamp(
    snapToGrid(before.x + dx, dashboard, options.snapEnabled),
    ...outwardRange(area.x, area.width, before.width)
  );
  const nextY = clamp(
    snapToGrid(before.y + dy, dashboard, options.snapEnabled),
    ...outwardRange(area.y, area.height, before.height)
  );
  const { x, y } = storedStep(options.around, {
    x: nextX - before.x,
    y: nextY - before.y,
  });
  translateItem(item, x, y);
};
