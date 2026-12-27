import { defaultItemName } from "./item-names";
import { createId } from "./ids";
import {
  constrainItem,
  itemBounds,
  keepInReach,
  translateItem,
} from "./geometry";
import { centerOf, type Position } from "./rotation";
import { ownSeenBox, wayOut, type PicturedTurns } from "./seen-places";
import {
  allItems,
  ancestors,
  commonParent,
  inDrawingOrder,
  insertItem,
  isAutomatic,
  isContainer,
  locate,
  moveItem,
  type Translate,
} from "./tree";
import { swapsSides, turnBack, turnPoint } from "./turned-space";
import type {
  ContainerBackground,
  ContainerItem,
  Dashboard,
  ItemBounds,
  PrimitiveDefinition,
  StudioItem,
} from "./types";

export const CONTAINER_TYPE = "container";
export const DEFAULT_CONTAINER_SIZE = 100;

export const defaultBackground = (): ContainerBackground => ({
  fill: "white",
  outline: "black",
  width: 1,
  radius: 0,
});

/** A plain container centred on (x, y) with the default look: white, black outline. */
export const createContainerItem = (
  dashboard: Dashboard,
  x: number,
  y: number
): ContainerItem => ({
  id: createId(),
  name: defaultItemName(allItems(dashboard.items), CONTAINER_TYPE),
  kind: "container",
  locked: false,
  hidden: false,
  x: Math.round(x - DEFAULT_CONTAINER_SIZE / 2),
  y: Math.round(y - DEFAULT_CONTAINER_SIZE / 2),
  width: DEFAULT_CONTAINER_SIZE,
  height: DEFAULT_CONTAINER_SIZE,
  grouped: false,
  background: defaultBackground(),
  children: [],
});

/** The box that contains every box given. */
export const boundingBox = (boxes: ItemBounds[]): ItemBounds => {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** What the backend measured for an item, if it has rendered it. */
export type Measure = (item: StudioItem) => ItemBounds | undefined;

/**
 * Whether `Make group` applies: items of one parent, or one plain container that does
 * not arrange its children. A group is as large as its members, so it cannot.
 */
export const canGroup = (dashboard: Dashboard, ids: string[]): boolean => {
  if (!commonParent(dashboard.items, ids)) return false;
  const [only] = ids;
  const item = only ? locate(dashboard.items, only)?.item : undefined;
  if (ids.length === 1 && item && isContainer(item)) {
    return !item.grouped && !isAutomatic(item);
  }
  return ids.every((id) => !locate(dashboard.items, id)?.item.locked);
};

export const canUngroup = (dashboard: Dashboard, id: string): boolean => {
  const item = locate(dashboard.items, id)?.item;
  return item !== undefined && isContainer(item) && item.grouped;
};

/**
 * Makes a group. Several items of one parent are wrapped in a new group the size of the
 * box around them as they are seen, placed where the topmost of them was; each keeps its
 * place on screen. A single plain container becomes a group and ungrouping makes it a
 * container again.
 * Returns the id of the group, or undefined when nothing could be grouped.
 */
export const groupItems = (
  dashboard: Dashboard,
  ids: string[],
  measure: Measure = () => undefined,
  picture?: PicturedTurns
): string | undefined => {
  if (!canGroup(dashboard, ids)) return undefined;
  const [only] = ids;
  const single = only ? locate(dashboard.items, only)?.item : undefined;
  if (ids.length === 1 && single && isContainer(single)) {
    single.savedBackground = single.background;
    single.grouped = true;
    single.background = null;
    return single.id;
  }
  const ordered = inDrawingOrder(dashboard.items, ids);
  const members = ordered.flatMap(
    (id) => locate(dashboard.items, id)?.item ?? []
  );
  const box = boundingBox(
    members.map((item) =>
      ownSeenBox(item, itemBounds(item, measure(item)), picture)
    )
  );
  const first = locate(dashboard.items, ordered[0] ?? "");
  const last = locate(dashboard.items, ordered[ordered.length - 1] ?? "");
  if (!first || !last) return undefined;
  const siblings = first.siblings;
  const index = last.index - (members.length - 1);
  const group: ContainerItem = {
    id: createId(),
    name: defaultItemName(allItems(dashboard.items), CONTAINER_TYPE),
    kind: "container",
    locked: false,
    hidden: false,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    grouped: true,
    background: null,
    children: members,
  };
  for (const member of members) {
    const at = siblings.indexOf(member);
    siblings.splice(at, 1);
    translateItem(member, -box.x, -box.y);
  }
  siblings.splice(index, 0, group);
  return group.id;
};

/**
 * Dissolves a group: its children move to the group's parent, at the group's place and
 * in the same order, and stay where they are on screen. `turn` gives them what a turn of the
 * group did. Returns their ids.
 */
export const ungroupItem = (
  dashboard: Dashboard,
  id: string,
  turn = (child: StudioItem): StudioItem => child
): string[] => {
  const found = locate(dashboard.items, id);
  if (!found || !isContainer(found.item) || !found.item.grouped) return [];
  const group = found.item;
  if (group.savedBackground !== undefined) {
    // It was a container before: it stays one, as it was.
    group.background = group.savedBackground;
    group.grouped = false;
    delete group.savedBackground;
    return [group.id];
  }
  for (const child of group.children) translateItem(child, group.x, group.y);
  const freed = group.children.map(turn);
  found.siblings.splice(found.index, 1, ...freed);
  return freed.map((child) => child.id);
};

const centerOn = (item: StudioItem, { x, y }: Position): void => {
  const middle = centerOf(itemBounds(item));
  translateItem(item, Math.round(x - middle.x), Math.round(y - middle.y));
};

/**
 * Centres a new item once more on the point where it was let go, if it lies across in its
 * container. It is held in the working area as it is seen there: upright, in one with its sides
 * swapped. A container can hang out.
 */
export const centerInTurned = (
  { items, display }: Dashboard,
  item: StudioItem,
  parentId: string | undefined,
  { x, y }: Position,
  bounds: Record<string, ItemBounds> = {}
): void => {
  const { degrees } = wayOut(items, parentId, { itemBounds: bounds });
  if (!swapsSides(degrees) || isContainer(item)) return;
  const { width: height, height: width } = display;
  centerOn(item, { x: y, y: x });
  constrainItem(item, { display: { ...display, width, height } });
  const held = centerOf(itemBounds(item));
  centerOn(item, { x: held.y, y: held.x });
};

/**
 * Puts a new item, whose coordinates are display coordinates, into a container (the top
 * level when `parentId` is undefined) as its last child and keeps its middle where it is on
 * screen. In something turned it is turned with that, as everything there. `bounds` says where
 * a layout has put that container.
 */
export const insertOnDisplay = (
  dashboard: Dashboard,
  item: StudioItem,
  parentId: string | undefined,
  definitions: PrimitiveDefinition[],
  bounds: Record<string, ItemBounds> = {}
): void => {
  const way = wayOut(dashboard.items, parentId, { itemBounds: bounds });
  centerOn(item, turnPoint(turnBack(way), centerOf(itemBounds(item))));
  keepInReach(item, dashboard.display, definitions);
  insertItem(dashboard, item, parentId);
};

/**
 * Moves an item to the container it was dropped on (the top level for undefined),
 * keeping it where it is on screen. Dropped into a container it becomes the last child;
 * taken out of one, it goes directly above the container it was taken out of.
 */
export const reparentByDrop = (
  dashboard: Dashboard,
  id: string,
  parentId: string | undefined,
  translate: Translate = translateItem
): void => {
  const from = locate(dashboard.items, id);
  if (!from || from.parent?.id === parentId) return;
  const leaving =
    parentId === undefined
      ? topLevelAncestor(dashboard, id)
      : ancestorChildOf(dashboard, id, parentId);
  moveItem(dashboard, id, parentId, translate);
  if (!leaving) return;
  const placed = locate(dashboard.items, id);
  const anchor = locate(dashboard.items, leaving.id);
  if (!placed || !anchor || placed.siblings !== anchor.siblings) return;
  placed.siblings.splice(placed.index, 1);
  const at = locate(dashboard.items, leaving.id);
  at?.siblings.splice((at?.index ?? 0) + 1, 0, placed.item);
};

/** The item at the top level that contains `id`, when `id` is inside a container. */
const topLevelAncestor = (
  dashboard: Dashboard,
  id: string
): StudioItem | undefined => {
  const chain = ancestors(dashboard.items, id);
  return chain[chain.length - 1];
};

/** The direct child of `parentId` that `id` is inside, if `parentId` is above it. */
const ancestorChildOf = (
  dashboard: Dashboard,
  id: string,
  parentId: string
): StudioItem | undefined => {
  const chain = ancestors(dashboard.items, id);
  const index = chain.findIndex((container) => container.id === parentId);
  return index > 0 ? chain[index - 1] : undefined;
};

/** Sets the background of a plain container; a group has none and is left alone. */
export const setContainerBackground = (
  dashboard: Dashboard,
  id: string,
  background: ContainerBackground | null
): void => {
  const item = locate(dashboard.items, id)?.item;
  if (item && isContainer(item) && !item.grouped && !item.locked) {
    item.background = background;
  }
};
