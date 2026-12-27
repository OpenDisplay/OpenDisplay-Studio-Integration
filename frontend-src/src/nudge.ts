import { freeStep, isFull } from "./display-fill";
import { columnLines, stepToColumn } from "./column-grid";
import { boundingBox } from "./container-ops";
import { itemBounds, outwardRange, translateItem } from "./geometry";
import type { Direction } from "./region-splits";
import {
  ownSeenBox,
  seenBoxOf,
  turnAround,
  type PicturedTurns,
} from "./seen-places";
import type { Position } from "./rotation";
import type { Axis } from "./snapping";
import { roomFor, stepWithin } from "./stored-limits";
import {
  absoluteBox,
  locate,
  topmost,
  type Location,
  type MeasuredBounds,
} from "./tree";
import { seenFrom, seenStep, storedStep, type Turn } from "./turned-space";
import type {
  Dashboard,
  ItemBounds,
  PrimitiveDefinition,
  StudioItem,
} from "./types";

const extentOf = (box: ItemBounds, axis: Axis): [number, number] =>
  axis === "x" ? [box.x, box.width] : [box.y, box.height];

const STEPS: Record<Direction, Position> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

/** The way of an arrow key in the order of the layout that has placed an element. */
export const stepInOrder = (
  items: StudioItem[],
  id: string,
  direction: Direction,
  picture?: PicturedTurns
): "up" | "down" => {
  const { x, y } = storedStep(turnAround(items, id, picture), STEPS[direction]);
  return x + y < 0 ? "up" : "down";
};

/** Whether an item may be moved: not locked, not pinned by an expression. */
export type Movable = (item: StudioItem) => boolean;

/**
 * The selected items that an arrow key moves; the others stay put. What is in one that moves goes
 * along with it.
 */
const movingAmong = (
  dashboard: Dashboard,
  ids: string[],
  movable: Movable
): Location[] => {
  const free = ids.filter((id) => {
    const item = locate(dashboard.items, id)?.item;
    return item && !item.locked && movable(item);
  });
  return topmost(dashboard, free).flatMap(
    (id) => locate(dashboard.items, id) ?? []
  );
};

/** The ones that can move along an axis, with the box around them as seen on the display. */
const freeAlong = (
  moving: Location[],
  axis: Axis,
  boxOf: (item: StudioItem) => ItemBounds,
  around?: Turn
): { free: Location[]; box?: ItemBounds } => {
  const free = moving.filter(({ item }) => !isFull(item, axis));
  if (free.length === 0) return { free };
  const boxes = free.map(({ item, offset }) =>
    seenFrom(around, absoluteBox(boxOf(item), offset))
  );
  return { free, box: boundingBox(boxes) };
};

/**
 * How far an arrow key moves a selection with Shift: to the next column or row when it is
 * directly on the display, and not at all beyond the last one, or by the snap size.
 */
export const snappedStep = (
  dashboard: Dashboard,
  ids: string[],
  direction: Direction,
  measure: MeasuredBounds,
  movable: Movable,
  picture?: PicturedTurns
): number => {
  const { display } = dashboard;
  const columns = columnLines(display);
  const moving = movingAmong(dashboard, ids, movable);
  if (!columns || moving.some(({ parent }) => parent)) return display.snapSize;
  const axis = direction === "left" || direction === "right" ? "x" : "y";
  const { box } = freeAlong(moving, axis, (item) =>
    ownSeenBox(item, itemBounds(item, measure(item)), picture)
  );
  // A key that is held stops at the last column instead of leaving it.
  return (box && stepToColumn(box, direction, columns)) ?? 0;
};

/**
 * Moves the selection by (dx, dy) display pixels. What moves may hang out of the working
 * area, as far as its own size beyond each edge and as its place can be stored, but not
 * farther. Items that cannot move stay put, and so does what is as long as the display along
 * that axis. Returns whether anything moved.
 */
export const nudgeItems = (
  dashboard: Dashboard,
  ids: string[],
  dx: number,
  dy: number,
  area: ItemBounds,
  movable: Movable,
  definitions: PrimitiveDefinition[],
  picture?: PicturedTurns
): boolean => {
  const moving = movingAmong(dashboard, ids, movable);
  // It is the same for all of them.
  const around =
    moving.length > 0
      ? turnAround(dashboard.items, moving[0].item.id, picture)
      : undefined;
  const stepAlong = (axis: Axis, wanted: number): number => {
    const { free, box } = freeAlong(
      moving,
      axis,
      (item) => seenBoxOf(item, picture),
      around
    );
    if (!box) return 0;
    const [start, length] = extentOf(box, axis);
    const [first, last] = outwardRange(...extentOf(area, axis), length);
    const step = Math.min(Math.max(wanted, first - start), last - start);
    const rooms = free.map(({ item }) =>
      roomFor(item, dashboard.display, definitions)
    );
    const stored = storedStep(around, { x: 0, y: 0, [axis]: step });
    return seenStep(around, stepWithin(stored, rooms))[axis];
  };
  const step = storedStep(around, {
    x: stepAlong("x", dx),
    y: stepAlong("y", dy),
  });
  if (step.x === 0 && step.y === 0) return false;
  for (const { item } of moving) {
    const { x, y } = freeStep(item, step);
    translateItem(item, x, y);
  }
  return true;
};
