/** Turning elements by hand, each about its own middle. */

import { hasFullSide } from "./display-fill";
import { isTurnable, ROTATION_KEY, turnedRight } from "./rotation";
import { isAutomatic, locate, replaceItem, topmost } from "./tree";
import type { ContainerItem, Dashboard, StudioItem } from "./types";

/**
 * Whether an element can be turned. The backend refuses a turn directly in an automatic
 * container and beside a full width or height, and a template would win over the new angle.
 */
export const canTurn = (item: StudioItem, parent?: ContainerItem): boolean =>
  !item.locked &&
  item.expressions?.[ROTATION_KEY] === undefined &&
  !hasFullSide(item) &&
  !(parent && isAutomatic(parent)) &&
  (item.kind !== "primitive" || isTurnable(item.primitive));

/** What turns of a selection. An element in a selected container turns with that. */
export const turnableIds = (dashboard: Dashboard, ids: string[]): string[] =>
  topmost(dashboard, ids).filter((id) => {
    const found = locate(dashboard.items, id);
    return found !== undefined && canTurn(found.item, found.parent);
  });

/** Turns elements by 90 degrees to the right. What cannot be turned stays as it is. */
export const turnRight = (dashboard: Dashboard, ids: string[]): void => {
  for (const id of turnableIds(dashboard, ids)) {
    const found = locate(dashboard.items, id);
    if (found) replaceItem(dashboard, turnedRight(found.item));
  }
};
