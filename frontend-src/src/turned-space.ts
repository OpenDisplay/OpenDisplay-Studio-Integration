/**
 * Where turned things are on the display, on exact pixels.
 *
 * Everything in a turned Inklet or container is stored and worked out upright. In here is
 * the way from such an upright place to where it is seen, and back. The names and the
 * results are those of `quarter_turn.py`. `y` goes down, and degrees are clockwise.
 */

import { entryFor, keptPerPicture } from "./canvas-frames";
import {
  ownRotation,
  positive,
  QUARTER,
  wrapDegrees,
  type Position,
} from "./rotation";
import { hasTextBox } from "./text-box";
import { absoluteBox, isContainer, withOffsets } from "./tree";
import type { ItemBounds, StudioItem } from "./types";

export { isTurned, ownRotation } from "./rotation";

/**
 * Some quarter turns about (0, 0), and then a move by `x` and `y`. That can say every
 * turn about any place, and several of them one after the other. With 0 degrees it can
 * still be a move.
 */
export interface Turn extends Position {
  degrees: number;
}

/** An upright box, and by how much it is turned about which point. */
export interface TurnedFrame {
  box: ItemBounds;
  pivot: Position;
  degrees: number;
}

export const NO_TURN: Turn = { degrees: 0, x: 0, y: 0 };

export const isQuarterTurn = (degrees: number): boolean =>
  degrees % QUARTER === 0;

/** Whether an angle makes the width of an element its height on the display. */
export const swapsSides = (degrees: number): boolean =>
  Math.abs(degrees % (2 * QUARTER)) === QUARTER;

/** A move of the upright space as it is seen on the display. */
export const turnVector = ({ degrees }: Turn, vector: Position): Position => {
  let { x, y } = vector;
  for (let turned = 0; turned < degrees; turned += QUARTER) {
    // Not `-y`, which makes a negative zero.
    [x, y] = [0 - y, x];
  }
  return { x, y };
};

export const turnPoint = (turn: Turn, point: Position): Position => {
  const { x, y } = turnVector(turn, point);
  return { x: x + turn.x, y: y + turn.y };
};

/** The box that a turned box fills. */
export const turnBox = (turn: Turn, box: ItemBounds): ItemBounds => {
  const one = turnPoint(turn, box);
  const other = turnPoint(turn, {
    x: box.x + box.width,
    y: box.y + box.height,
  });
  return {
    x: Math.min(one.x, other.x),
    y: Math.min(one.y, other.y),
    width: Math.abs(one.x - other.x),
    height: Math.abs(one.y - other.y),
  };
};

/** The quarter turns that leave `point` where it is. */
export const turnAbout = (point: Position, degrees: number): Turn => {
  const turn = { ...NO_TURN, degrees: positive(degrees) };
  const { x, y } = turnVector(turn, point);
  return { ...turn, x: point.x - x, y: point.y - y };
};

/** First `inner` and then `outer`, as one turn. */
export const after = (outer: Turn, inner: Turn): Turn => ({
  ...turnPoint(outer, inner),
  degrees: positive(outer.degrees + inner.degrees),
});

/** The way from the display to the upright space. */
export const turnBack = (turn: Turn): Turn => {
  const back = { ...NO_TURN, degrees: positive(-turn.degrees) };
  const { x, y } = turnVector(back, turn);
  return { ...back, x: 0 - x, y: 0 - y };
};

/**
 * Both ways between the upright space in a turned container and the display, for what moves in
 * it. `around` are the turns of all containers around it, or nothing if none is turned.
 */
export const seenFrom = (
  around: Turn | undefined,
  box: ItemBounds
): ItemBounds => (around ? turnBox(around, box) : box);

/** A step on the display as it is stored. */
export const storedStep = (
  around: Turn | undefined,
  step: Position
): Position => (around ? turnVector(turnBack(around), step) : step);

/** A stored step as it is seen on the display. */
export const seenStep = (around: Turn | undefined, step: Position): Position =>
  around ? turnVector(around, step) : step;

/** Whether an item turns about the middle of its frame, and not about that of its ink. */
export const turnsAboutFrame = (item: StudioItem): boolean =>
  item.kind !== "primitive" || hasTextBox(item.primitive);

/**
 * The point that something with a frame turns about. It is whole for odd sides too, so four
 * quarter turns lead back to the first picture.
 */
export const framePoint = (box: ItemBounds): Position => ({
  x: box.x + Math.floor(box.width / 2),
  y: box.y + Math.floor(box.height / 2),
});

/**
 * For each container, the turns that count for the places in it as one, with its own. `frames` are
 * those of `canvasFrames`: only the picture says where an automatic layout has put a container.
 * A turned one without a frame there is left out, with all in it.
 */
export const turnsInside = (
  items: StudioItem[],
  frames: Record<string, ItemBounds>
): Map<string, Turn> => {
  const inside = new Map<string, Turn>();
  for (const { item, offset, parent, arranged } of withOffsets(items)) {
    const around = parent ? inside.get(parent.id) : NO_TURN;
    if (!around || !isContainer(item)) continue;
    const degrees = ownRotation(item);
    const frame = arranged
      ? entryFor(frames, item.id)
      : absoluteBox(item, offset);
    if (degrees === 0) inside.set(item.id, around);
    else if (frame) {
      const own = turnAbout(framePoint(frame), degrees);
      inside.set(item.id, after(around, own));
    }
  }
  return inside;
};

const findTurns = (
  items: StudioItem[],
  frames: Record<string, ItemBounds>
): Map<string, Turn> => {
  const inside = turnsInside(items, frames);
  const turns = new Map<string, Turn>();
  for (const { item, parent } of withOffsets(items)) {
    const around = parent ? inside.get(parent.id) : NO_TURN;
    if (around) turns.set(item.id, around);
  }
  return turns;
};

/** For each item, the turns of all containers around it as one. */
export const turnsAround = keptPerPicture(findTurns);

/**
 * How the canvas draws an upright box with a turn of its own: its point goes where
 * `around` puts it, the box keeps its distance to that point, and the angles add up.
 */
export const turnedFrame = (own: TurnedFrame, around: Turn): TurnedFrame => {
  const pivot = turnPoint(around, own.pivot);
  const move = { x: pivot.x - own.pivot.x, y: pivot.y - own.pivot.y };
  return {
    box: absoluteBox(own.box, move),
    pivot,
    degrees: wrapDegrees(own.degrees + around.degrees),
  };
};

/** The upright box around a turned one. For quarter turns there is no rounding error. */
export const boundsOf = ({ box, pivot, degrees }: TurnedFrame): ItemBounds => {
  if (isQuarterTurn(degrees)) return turnBox(turnAbout(pivot, degrees), box);
  const radians = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const corners = [box.x, box.x + box.width].flatMap((left) =>
    [box.y, box.y + box.height].map((top) => ({
      x: pivot.x + (left - pivot.x) * cos - (top - pivot.y) * sin,
      y: pivot.y + (left - pivot.x) * sin + (top - pivot.y) * cos,
    }))
  );
  const x = Math.min(...corners.map((corner) => corner.x));
  const y = Math.min(...corners.map((corner) => corner.y));
  const right = Math.max(...corners.map((corner) => corner.x));
  const bottom = Math.max(...corners.map((corner) => corner.y));
  return { x, y, width: right - x, height: bottom - y };
};
