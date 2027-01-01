/** What goes from one container to another, where one of them can be turned. */

import { itemBounds, translateItem } from "./item-box";
import { itemLocks } from "./locks";
import {
  centerOf,
  isTurnable,
  ownRotation,
  positive,
  ROTATION_KEY,
  turningPoint,
  withRotation,
  wrapDegrees,
  type Position,
} from "./rotation";
import {
  turnAbout,
  turnBack,
  turnPoint,
  turnsAboutFrame,
  type Turn,
} from "./turned-space";
import type { PrimitiveDefinition, StudioItem } from "./types";

/**
 * The item in other surroundings, with the angle and the place that keep what is seen of it.
 * `from` and `to` are the turns around it, as `turnsAround` gives them.
 *
 * Its coordinates are those of the upright display, before and after. `middle` is the middle
 * of the ink of a primitive there, from `itemPivots`, or that of the frame of anything else;
 * without it that of its box counts.
 */
export const rehung = <Item extends StudioItem>(
  item: Item,
  from: Turn,
  to: Turn,
  middle: Position = centerOf(itemBounds(item))
): Item => {
  const pointAt = (degrees: number): Position =>
    turnsAboutFrame(item)
      ? { x: Math.floor(middle.x), y: Math.floor(middle.y) }
      : turningPoint(middle, degrees);
  const before = ownRotation(item);
  const after = before + from.degrees - to.degrees;
  // One point is enough to see how far the turn at the new place would miss the old one.
  const point = pointAt(before);
  const wanted = turnPoint(turnBack(to), turnPoint(from, point));
  const reached = turnPoint(turnAbout(pointAt(after), after), point);
  const isTurned = from.degrees !== to.degrees;
  const copy = structuredClone(item);
  const moved = isTurned ? withRotation(copy, wrapDegrees(after)) : copy;
  // The middle of an element at any other angle can land between two pixels.
  translateItem(
    moved,
    Math.round(wanted.x - reached.x),
    Math.round(wanted.y - reached.y)
  );
  return moved;
};

/**
 * Whether an item can keep its look where everything is turned by `angle` more or less. A
 * template for its angle or its place cannot be turned. What is in a container goes along.
 */
export const canRehang = (
  item: StudioItem,
  angle: number,
  definitions: PrimitiveDefinition[]
): boolean =>
  positive(angle) === 0 ||
  item.kind !== "primitive" ||
  (isTurnable(item.primitive) &&
    item.expressions?.[ROTATION_KEY] === undefined &&
    itemLocks(item, definitions).position.length === 0);
