import { shortText } from "./stored-limits";
import { strings } from "./strings";
import { allItems, findItem } from "./tree";
import type { Dashboard, StudioItem } from "./types";

/** What makes an element a touch area, within the limits of the backend (`items.py`). */

export const MAX_TOUCH_AREAS = 50;
export const MAX_TOUCH_NAME_LENGTH = 50;
export const SWIPES: string[] = [
  "swipe_left",
  "swipe_right",
  "swipe_up",
  "swipe_down",
];
/** A tap is told by the name of its area. These say something else in the same place. */
const RESERVED_NAMES = [...SWIPES, "unknown", "unavailable"];

export const isReservedName = (name: string): boolean =>
  RESERVED_NAMES.includes(name.trim().toLowerCase());

/** The name without what the backend refuses, such as an invisible character from a website. */
export const cleanTouchName = (text: string): string => {
  const shown = text
    .replace(/\p{Z}/gu, " ")
    .replace(/(?![\u200c\u200d])\p{C}/gu, "");
  return shortText(shown.trim(), MAX_TOUCH_NAME_LENGTH).trim();
};

/** What an area is called at first: as its element, if that is possible. */
export const firstTouchName = ({ name }: StudioItem): string => {
  const cleaned = cleanTouchName(name);
  return cleaned && !isReservedName(cleaned) ? cleaned : strings.touch.area;
};

const areasIn = (items: StudioItem[]): number =>
  allItems(items).filter(({ touch }) => touch).length;

export const hasTouchAreas = ({ items }: Dashboard): boolean =>
  areasIn(items) > 0;

/** Whether a dashboard can have the areas of these elements too. */
export const hasRoomForAreas = (
  { items }: Dashboard,
  arriving: StudioItem[]
): boolean => {
  const added = areasIn(arriving);
  return added === 0 || areasIn(items) + added <= MAX_TOUCH_AREAS;
};

export const canAddArea = ({ items }: Dashboard): boolean =>
  areasIn(items) < MAX_TOUCH_AREAS;

/** Marks an element as a touch area of that name. Without a name it is none any more. */
export const setTouch = (
  dashboard: Dashboard,
  itemId: string,
  name: string | undefined
): void => {
  const item = findItem(dashboard.items, itemId);
  if (!item) return;
  if (name === undefined) delete item.touch;
  else item.touch = { name };
};
