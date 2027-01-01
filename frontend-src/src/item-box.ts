import {
  isMeasured,
  primitiveBounds,
  translatePrimitive,
} from "./primitive-shape";
import { withDrawnBox } from "./text-box";
import type { ItemBounds, StudioItem } from "./types";

/**
 * Where an item is drawn. Text and QR codes take their size from `measured`, what the
 * backend reports for the last render; until there is one, or for shapes whose size
 * follows from their fields, the panel works it out itself.
 */
export const itemBounds = (
  item: StudioItem,
  measured?: ItemBounds
): ItemBounds => {
  if (item.kind === "widget") {
    return item.frame;
  }
  if (item.kind === "container") {
    return { x: item.x, y: item.y, width: item.width, height: item.height };
  }
  return primitiveBounds(
    withDrawnBox(item, measured),
    isMeasured(item.primitive) ? measured : undefined
  );
};

export const translateItem = (
  item: StudioItem,
  dx: number,
  dy: number
): void => {
  if (item.kind === "widget") {
    item.frame.x += dx;
    item.frame.y += dy;
    return;
  }
  if (item.kind === "container") {
    item.x += dx;
    item.y += dy;
    return;
  }
  translatePrimitive(item.primitive, dx, dy);
};
