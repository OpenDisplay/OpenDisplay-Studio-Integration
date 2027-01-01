import { anchorFraction } from "./anchor";
import {
  itemBounds,
  keepInReach,
  translateItem,
  workingArea,
} from "./geometry";
import { ownSeenBox, turnAround, type PicturedTurns } from "./seen-places";
import { locate } from "./tree";
import { seenFrom, storedStep } from "./turned-space";
import type { Dashboard, ItemBounds, PrimitiveDefinition } from "./types";

/**
 * "Align in Parent": put an element at one of nine places of the box it lives in, as the
 * 3 x 3 grid of the reference designer does. The first letter of a place is the column (left,
 * middle, right), the second the row (top, middle, bottom), the same as an anchor.
 */

/** The box an item is placed in, in the coordinates the item stores. */
const parentBox = (
  dashboard: Dashboard,
  itemId: string
): ItemBounds | undefined => {
  const found = locate(dashboard.items, itemId);
  if (!found) return undefined;
  const { parent } = found;
  if (parent) return { x: 0, y: 0, width: parent.width, height: parent.height };
  return workingArea(dashboard);
};

/**
 * Move an element to a place of its parent: a container, or the working area of the
 * display. `measured` is what the backend measured, which text and QR codes need to know
 * their size, and `picture` says how it is turned. A locked element stays where it is.
 */
export const alignInParent = (
  dashboard: Dashboard,
  itemId: string,
  place: string,
  definitions: PrimitiveDefinition[],
  measured?: ItemBounds,
  picture?: PicturedTurns
): void => {
  const found = locate(dashboard.items, itemId);
  const area = parentBox(dashboard, itemId);
  if (!found || !area || found.item.locked) return;
  const upright = itemBounds(found.item, measured);
  const around = turnAround(dashboard.items, itemId, picture);
  // Only the distance between the two counts, so where their container begins does not matter.
  const parent = seenFrom(around, area);
  const bounds = seenFrom(around, ownSeenBox(found.item, upright, picture));
  const fraction = anchorFraction(place, "lt");
  const targetX = parent.x + (parent.width - bounds.width) * fraction.x;
  const targetY = parent.y + (parent.height - bounds.height) * fraction.y;
  const { x, y } = storedStep(around, {
    x: Math.round(targetX - bounds.x),
    y: Math.round(targetY - bounds.y),
  });
  translateItem(found.item, x, y);
  keepInReach(found.item, dashboard.display, definitions);
};
