/**
 * Resizing something at a quarter turn. The pointer and everything around are turned back to
 * where the element is upright, and it is resized there. With another size it turns about
 * another point, so it is moved until the side across is seen where it was.
 */

import { itemBounds } from "./item-box";
import { drivesGeometry } from "./locks";
import { remeasured } from "./primitive-shape";
import type { Position } from "./rotation";
import { ownFrame, type PicturedTurns } from "./seen-places";
import type { Axis, Guide, SnapTargets } from "./snapping";
import { absoluteBox, type Offset } from "./tree";
import {
  isQuarterTurn,
  swapsSides,
  turnAbout,
  turnBack,
  turnBox,
  turnPoint,
  type Turn,
} from "./turned-space";
import type { ItemBounds, PrimitiveDefinition, StudioItem } from "./types";

const OTHER: Record<Axis, Axis> = { x: "y", y: "x" };
const TEXTS = ["text", "multiline"];

/**
 * Whether something turned by `degrees` has squares. Any number of it can change with its size,
 * so none may come from a template. Only the picture knows the middle of a text.
 */
export const hasTurnedSquares = (
  item: StudioItem,
  degrees: number,
  definitions: PrimitiveDefinition[]
): boolean =>
  isQuarterTurn(degrees) &&
  !(item.kind === "primitive" && TEXTS.includes(item.primitive.type)) &&
  !drivesGeometry(item, definitions);

/** The upright box of `item` on the display; texts and codes go by what was measured. */
export const resizedBox = (
  original: StudioItem,
  item: StudioItem,
  measured: ItemBounds | undefined,
  offset: Offset
): ItemBounds => {
  const size =
    measured && original.kind === "primitive" && item.kind === "primitive"
      ? remeasured(original.primitive, item.primitive, measured)
      : measured;
  return absoluteBox(itemBounds(item, size), offset);
};

/** The turn of an element with this upright box on the display, as its frame is drawn. */
export const ownTurn = (
  item: StudioItem,
  box: ItemBounds,
  picture?: PicturedTurns
): Turn => {
  const { pivot, degrees } = ownFrame(item, box, picture);
  return turnAbout(pivot, degrees);
};

/**
 * The move after which the box is seen where the turn of the `start` would show it. It is in
 * whole pixels, so an Image that turns about half a pixel can be that far off.
 */
export const moveBack = (start: Turn, now: Turn): Offset => ({
  x: Math.round(start.x - now.x),
  y: Math.round(start.y - now.y),
});

/** Lines across an axis are lines across the other one after a turn by 90 or 270 degrees. */
const axisAfter = (axis: Axis, { degrees }: Turn): Axis =>
  swapsSides(degrees) ? OTHER[axis] : axis;

const turnLine = (turn: Turn, axis: Axis, line: number): number => {
  const point: Position = { x: 0, y: 0, [axis]: line };
  return turnPoint(turn, point)[axisAfter(axis, turn)];
};

const turnColumns = (
  turn: Turn,
  columns: NonNullable<SnapTargets["columns"]>
): SnapTargets["columns"] => {
  const along = (axis: Axis) => {
    const from = axisAfter(axis, turn);
    const isReversed = turnLine(turn, from, 1) < turnLine(turn, from, 0);
    const { starts, ends } = columns[from];
    const turned = (lines: readonly number[]): number[] =>
      lines.map((line) => turnLine(turn, from, line));
    return isReversed
      ? { starts: turned(ends), ends: turned(starts) }
      : { starts: turned(starts), ends: turned(ends) };
  };
  return { x: along("x"), y: along("y") };
};

/** What an element snaps to, where it is upright. */
export const targetsBack = (
  start: Turn,
  { siblings, parent, columns }: SnapTargets
): SnapTargets => {
  const back = turnBack(start);
  return {
    siblings: siblings.map((box) => turnBox(back, box)),
    parent: turnBox(back, parent),
    columns: columns && turnColumns(back, columns),
  };
};

/** A line where the element is upright, as it is seen on the display. */
export const turnGuide = (
  turn: Turn,
  { axis, position, from, to }: Guide
): Guide => {
  const across = OTHER[axis];
  const ends = [from, to].map((end) => turnLine(turn, across, end));
  return {
    axis: axisAfter(axis, turn),
    position: turnLine(turn, axis, position),
    from: Math.min(...ends),
    to: Math.max(...ends),
  };
};
