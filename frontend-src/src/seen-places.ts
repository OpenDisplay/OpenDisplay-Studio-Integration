/**
 * Where the elements of a dashboard are seen, after their own turn and those around them.
 *
 * The dashboard, the frames of the last picture and most calculations are upright. What the
 * user points at is not.
 */

import { canvasFrames, entryFor } from "./canvas-frames";
import { pivotOf, ROTATION_KEY, type Position } from "./rotation";
import {
  boundsOf,
  framePoint,
  isQuarterTurn,
  NO_TURN,
  ownRotation,
  turnedFrame,
  turnsAround,
  type Turn,
  type TurnedFrame,
} from "./turned-space";
import type { ComposePreviewResponse, ItemBounds, StudioItem } from "./types";

/** What the last picture says about turns. */
export type PicturedTurns = Pick<
  ComposePreviewResponse,
  "itemBounds" | "itemPivots" | "itemRotations"
>;

export interface SeenPlaces {
  /** An upright box of an element as the canvas draws it, at its true angle. */
  frameOf(item: StudioItem, box: ItemBounds): TurnedFrame;
  /**
   * The upright box around it for calculations, in whole pixels. An element at any other angle
   * than a quarter turn counts as if it had none: its true box has fractions, which must not
   * get into the dashboard.
   */
  boxOf(item: StudioItem, box: ItemBounds): ItemBounds;
}

const NOT_PICTURED: PicturedTurns = { itemBounds: {} };

/**
 * How far an element is turned itself. Only the picture knows what a template gives. In every
 * other case the stored angle is newer.
 */
export const drawnRotation = (
  item: StudioItem,
  picture: PicturedTurns = NOT_PICTURED
): number => {
  const isDriven = item.expressions?.[ROTATION_KEY] !== undefined;
  const drawn = isDriven ? entryFor(picture.itemRotations, item.id) : undefined;
  return drawn ?? ownRotation(item);
};

const pivotIn = (
  picture: PicturedTurns,
  item: StudioItem,
  box: ItemBounds
): Position => {
  if (item.kind !== "primitive") return framePoint(box);
  const pivot = entryFor(picture.itemPivots, item.id);
  const drawn = entryFor(picture.itemBounds, item.id);
  return pivotOf(box, pivot && drawn ? { pivot, box: drawn } : undefined);
};

/** The whole pixels that a box touches. */
const wholeBox = ({ x, y, width, height }: ItemBounds): ItemBounds => {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  return {
    x: left,
    y: top,
    width: Math.ceil(x + width) - left,
    height: Math.ceil(y + height) - top,
  };
};

/** Where `items` are seen. Without a `picture` that follows from what is stored. */
export const seenPlaces = (
  items: StudioItem[],
  picture: PicturedTurns = NOT_PICTURED
): SeenPlaces => {
  const turns = turnsAround(items, canvasFrames(items, picture.itemBounds));
  const around = ({ id }: StudioItem): Turn => turns.get(id) ?? NO_TURN;
  const seenAt = (
    item: StudioItem,
    box: ItemBounds,
    degrees: number
  ): TurnedFrame => {
    const pivot = pivotIn(picture, item, box);
    return turnedFrame({ box, pivot, degrees }, around(item));
  };
  return {
    frameOf: (item, box) => seenAt(item, box, drawnRotation(item, picture)),
    boxOf: (item, box) => {
      const drawn = drawnRotation(item, picture);
      const degrees = isQuarterTurn(drawn) ? drawn : 0;
      const isTurned = degrees !== 0 || around(item) !== NO_TURN;
      return isTurned ? wholeBox(boundsOf(seenAt(item, box, degrees))) : box;
    },
  };
};
