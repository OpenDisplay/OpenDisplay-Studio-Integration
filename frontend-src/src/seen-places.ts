/**
 * Where the elements of a dashboard are seen, after their own turn and those around them.
 *
 * The dashboard, the frames of the last picture and most calculations are upright. What the
 * user points at is not.
 */

import { canvasFrames, entryFor } from "./canvas-frames";
import { itemBounds } from "./item-box";
import { pivotOf, ROTATION_KEY, type Position } from "./rotation";
import {
  after,
  boundsOf,
  framePoint,
  isQuarterTurn,
  isTurned,
  NO_TURN,
  ownRotation,
  turnedFrame,
  turnsAboutFrame,
  turnsAround,
  turnsInside,
  type Turn,
  type TurnedFrame,
} from "./turned-space";
import { displayOrigin, isDebugGrid, locate, outermost } from "./tree";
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

/** The angle that calculations go by: any other than a quarter turn counts as none. */
export const countedRotation = (
  item: StudioItem,
  picture?: PicturedTurns
): number => {
  const degrees = drawnRotation(item, picture);
  return isQuarterTurn(degrees) ? degrees : 0;
};

/**
 * The turns that count for the places in a container as one, with its own, or nothing if none is
 * turned. They are worked out for these places alone and not kept: whoever asks is about to
 * change them.
 */
export const turnInside = (
  items: StudioItem[],
  containerId: string | undefined,
  { itemBounds: pictured }: PicturedTurns = NOT_PICTURED
): Turn | undefined => {
  if (!containerId || !outermost(items, containerId, isTurned)) {
    return undefined;
  }
  const frames = canvasFrames(items, { ...pictured });
  return turnsInside(items, frames).get(containerId);
};

/** The same for what is around an element. */
export const turnAround = (
  items: StudioItem[],
  id: string,
  picture?: PicturedTurns
): Turn | undefined => {
  return turnInside(items, locate(items, id)?.parent?.id, picture);
};

/** The way from the places that are stored in a container to where they are on the display. */
export const wayOut = (
  items: StudioItem[],
  containerId: string | undefined,
  picture: PicturedTurns
): Turn => {
  const origin = displayOrigin(items, containerId, picture.itemBounds);
  const turn = turnInside(items, containerId, picture) ?? NO_TURN;
  return after(turn, { ...origin, degrees: 0 });
};

const pivotIn = (
  picture: PicturedTurns,
  item: StudioItem,
  box: ItemBounds,
  degrees: number
): Position => {
  if (turnsAboutFrame(item)) return framePoint(box);
  const pivot = entryFor(picture.itemPivots, item.id);
  const drawn = entryFor(picture.itemBounds, item.id);
  const reported = pivot && drawn ? { pivot, box: drawn } : undefined;
  return pivotOf(box, reported, degrees);
};

/** The middle of what an element draws or of its frame, in its own coordinates. */
export const inkMiddle = (item: StudioItem, picture: PicturedTurns): Position =>
  pivotIn(
    picture,
    item,
    itemBounds(item, entryFor(picture.itemBounds, item.id)),
    0
  );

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

const seenFrame = (
  item: StudioItem,
  box: ItemBounds,
  around: Turn,
  picture: PicturedTurns,
  degrees = drawnRotation(item, picture)
): TurnedFrame =>
  turnedFrame(
    { box, pivot: pivotIn(picture, item, box, degrees), degrees },
    around
  );

/** The same without what is around it, in the coordinates of `box`. */
export const ownFrame = (
  item: StudioItem,
  box: ItemBounds,
  picture: PicturedTurns = NOT_PICTURED
): TurnedFrame => seenFrame(item, box, NO_TURN, picture);

const seenBoxAfter = (
  item: StudioItem,
  box: ItemBounds,
  around: Turn,
  picture: PicturedTurns
): ItemBounds => {
  const degrees = countedRotation(item, picture);
  if (degrees === 0 && around === NO_TURN) return box;
  return wholeBox(boundsOf(seenFrame(item, box, around, picture, degrees)));
};

/**
 * The box that is seen after the turn of the element itself, in the coordinates of `box`. What
 * is around it does not count.
 */
export const ownSeenBox = (
  item: StudioItem,
  box: ItemBounds,
  picture: PicturedTurns = NOT_PICTURED
): ItemBounds => seenBoxAfter(item, box, NO_TURN, picture);

/**
 * The same from the fields of an element. An upright one goes by them alone. For a turned one
 * the size of a text decides where it is seen, so that comes from the picture.
 */
export const seenBoxOf = (
  item: StudioItem,
  picture: PicturedTurns = NOT_PICTURED
): ItemBounds => {
  const isUpright = countedRotation(item, picture) === 0;
  const measured = isUpright
    ? undefined
    : entryFor(picture.itemBounds, item.id);
  return ownSeenBox(item, itemBounds(item, measured), picture);
};

/** Where `items` are seen. Without a `picture` that follows from what is stored. */
export const seenPlaces = (
  items: StudioItem[],
  picture: PicturedTurns = NOT_PICTURED
): SeenPlaces => {
  const turns = turnsAround(items, canvasFrames(items, picture.itemBounds));
  // The debug grid shows places of the display, so it is not turned with what it is in.
  const around = (item: StudioItem): Turn =>
    (isDebugGrid(item) ? undefined : turns.get(item.id)) ?? NO_TURN;
  return {
    frameOf: (item, box) => seenFrame(item, box, around(item), picture),
    boxOf: (item, box) => seenBoxAfter(item, box, around(item), picture),
  };
};
