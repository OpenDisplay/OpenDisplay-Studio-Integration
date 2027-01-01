import {
  keepDrawnSize,
  refusedElement,
  type RefusedElement,
} from "./becoming-automatic";
import {
  groupItems,
  reparentByDrop,
  ungroupItem,
  type Measure,
} from "./container-ops";
import { moveLayer } from "./dashboard-ops";
import { layerDestination, type DesignPolicy } from "./design-policy";
import { VISIBLE_KEY } from "./expressions";
import { itemBounds, keepInReach, translateItem } from "./geometry";
import {
  containerLayoutOf,
  customRules,
  releaseSize,
  type ContainerLayout,
  type LayoutPlan,
} from "./layout-controls";
import { isMisplacedRule, modeOf } from "./misplaced-rules";
import { sizeLimit } from "./primitives";
import { canRehang, rehung } from "./rehung";
import { withRotation, wrapDegrees } from "./rotation";
import { inkMiddle, turnInside, type PicturedTurns } from "./seen-places";
import { isStorable, MAX_DEPTH } from "./stored-limits";
import { strings } from "./strings";
import { hasRoomForAreas, MAX_TOUCH_AREAS } from "./touch-mark";
import {
  allItems,
  ancestors,
  displayOrigin,
  isAutomatic,
  isContainer,
  isDebugGrid,
  isWithin,
  locate,
  removeFromTree,
  replaceItem,
  slotBeside,
  topmost,
  type Offset,
} from "./tree";
import {
  framePoint,
  isTurned,
  NO_TURN,
  ownRotation,
  storedStep,
  turnAbout,
  type Turn,
} from "./turned-space";
import type {
  ComposePreviewResponse,
  ContainerItem,
  Dashboard,
  FreedContainer,
  ItemBounds,
  PrimitiveDefinition,
  StudioItem,
  WidgetDefinition,
} from "./types";

/**
 * Putting elements into containers that arrange them, and taking them out again. Such a
 * container places its elements in their order, so what matters going in is the place in that
 * order and a size, and going out where the layout had put the element.
 */

type Bounds = Record<string, ItemBounds>;

/** Why a container does not take an element, or elements cannot be grouped or ungrouped. */
export type Refusal =
  | { reason: "unturnable"; name: string }
  | { reason: "second-grid" }
  | { reason: "locked"; container: string }
  | { reason: "depth"; name: string }
  | { reason: "group-depth" }
  | { reason: "group-size" }
  | { reason: "group-place" }
  | { reason: "touch-areas" }
  | { reason: "ungroup"; name: string }
  | { reason: "placement"; element: RefusedElement; layout: ContainerLayout };

const containerOf = (
  items: StudioItem[],
  id: string | undefined
): ContainerItem | undefined => {
  const found = id ? locate(items, id)?.item : undefined;
  return found && isContainer(found) ? found : undefined;
};

/** How many levels of containers an element has, itself included. */
export const levelsOf = (item: StudioItem): number =>
  isContainer(item) ? 1 + Math.max(0, ...item.children.map(levelsOf)) : 0;

/** Whether elements would be nested too deep in a container, or at the top level. */
const isTooDeep = (
  items: StudioItem[],
  containerId: string | undefined,
  arriving: StudioItem
): boolean => {
  const above = containerId ? ancestors(items, containerId).length + 1 : 0;
  return above + levelsOf(arriving) > MAX_DEPTH;
};

/** Why elements cannot be in a container with this layout. */
const placementRefusal = (
  items: StudioItem[],
  layout: ContainerLayout,
  definitions: PrimitiveDefinition[]
): Refusal | undefined => {
  const element = refusedElement(items, definitions, layout !== "absolute");
  return element && { reason: "placement", element, layout };
};

/** A dashboard with two debug grids cannot be saved, wherever they are in it. */
const hasSecondGrid = (items: StudioItem[]): boolean =>
  allItems(items).filter(isDebugGrid).length > 1;

/**
 * Why `arriving` cannot go into a container, or `undefined` when all of them can. One that
 * does not arrange its elements refuses only what no container can have. With `isMove` they
 * are in the dashboard already. They have the angle that they get there.
 */
export const insertionRefusal = (
  dashboard: Dashboard,
  arriving: StudioItem[],
  containerId: string | undefined,
  definitions: PrimitiveDefinition[],
  { isMove = false } = {}
): Refusal | undefined => {
  const { items } = dashboard;
  if (!isMove && hasSecondGrid([...items, ...arriving])) {
    return { reason: "second-grid" };
  }
  const container = containerOf(items, containerId);
  if (!container) return undefined;
  const isArranged = isAutomatic(container);
  if (isArranged && container.locked) {
    return { reason: "locked", container: container.name };
  }
  const layout = containerLayoutOf(container.layoutRules ?? {});
  const refusal = placementRefusal(arriving, layout, definitions);
  if (refusal) return refusal;
  const tooDeep = arriving.find((item) => isTooDeep(items, container.id, item));
  return tooDeep && { reason: "depth", name: tooDeep.name };
};

/**
 * Why elements cannot be wrapped in a new group, or `undefined` when they can. A container
 * alone becomes a group itself, so it gets nothing around it.
 */
export const groupRefusal = (
  dashboard: Dashboard,
  ids: string[],
  definitions: PrimitiveDefinition[],
  measure?: Measure,
  picture?: PicturedTurns
): Refusal | undefined => {
  const members = ids.flatMap((id) => locate(dashboard.items, id)?.item ?? []);
  if (members.length === 1 && isContainer(members[0])) return undefined;
  const refusal = placementRefusal(members, "absolute", definitions);
  if (refusal) return refusal;
  const grouped = structuredClone(dashboard);
  const groupId = groupItems(grouped, ids, measure, picture);
  const found = locate(grouped.items, groupId ?? "");
  if (!found) return undefined;
  const { item: group, parent } = found;
  if (isTooDeep(grouped.items, parent?.id, group)) {
    return { reason: "group-depth" };
  }
  if (isStorable(group, dashboard.display, definitions)) return undefined;
  const { width, height } = itemBounds(group);
  const { display } = dashboard;
  const isTooLarge =
    width > sizeLimit(display.width) || height > sizeLimit(display.height);
  return { reason: isTooLarge ? "group-size" : "group-place" };
};

/**
 * Dissolves a group as `ungroupItem` does, and what was in a turned one is seen as before.
 * `picture` knows about the middles of what primitives draw.
 */
export const dissolveGroup = (
  dashboard: Dashboard,
  id: string,
  picture: PicturedTurns = { itemBounds: {} }
): string[] => {
  const group = containerOf(dashboard.items, id);
  if (!group || !isTurned(group)) return ungroupItem(dashboard, id);
  const own = turnAbout(framePoint(itemBounds(group)), ownRotation(group));
  return ungroupItem(dashboard, id, (child) =>
    rehung(child, own, NO_TURN, inkMiddle(child, picture))
  );
};

/**
 * Why a group cannot be dissolved: outside of it, an element would be too far away, or cannot take
 * over the turn of the group. One that was a container before stays one, and keeps its turn.
 */
export const ungroupRefusal = (
  dashboard: Dashboard,
  id: string,
  definitions: PrimitiveDefinition[],
  picture?: PicturedTurns
): Refusal | undefined => {
  const group = containerOf(dashboard.items, id);
  if (group && group.savedBackground === undefined) {
    const refusal = turnRefusal(
      group.children,
      ownRotation(group),
      definitions
    );
    if (refusal) return refusal;
  }
  const ungrouped = structuredClone(dashboard);
  const freed = dissolveGroup(ungrouped, id, picture).flatMap(
    (child) => locate(ungrouped.items, child)?.item ?? []
  );
  const tooFar = freed.find(
    (item) => !isStorable(item, dashboard.display, definitions)
  );
  return tooFar && { reason: "ungroup", name: tooFar.name };
};

/** What is in the way of an element. An absolute container takes a single expression. */
const placementReason = (
  { label, blocker: { field } }: RefusedElement,
  layout: ContainerLayout
): string => {
  const { notSingle, refusedBecause } = strings.layoutRules;
  const hasOwnReason = field === "points" || field === VISIBLE_KEY;
  return layout === "absolute" && !hasOwnReason
    ? notSingle(label)
    : refusedBecause(field, label);
};

/** Why a container cannot take an element, and what helps; `isNew` for one from the library. */
export const placementText = (
  element: RefusedElement,
  layout: ContainerLayout,
  isNew = false
): string => {
  const text = strings.layoutRules;
  const { name, blocker } = element;
  const help = isNew ? text.groupOutside : text.groupFirst;
  const sentences = [
    text.refused(name, layout),
    placementReason(element, layout),
    ...(blocker.wrapperHelps ? [help] : []),
  ];
  return sentences.join(" ");
};

/** Why something is off for what is selected; empty if nothing is off. */
export const rotationNotice = (policy: DesignPolicy, ids: string[]): string =>
  policy.isHeldByRotation(ids) ? strings.layoutRules.rotatedApart : "";

export const refusalText = (refusal: Refusal, isNew = false): string => {
  const text = strings.layoutRules;
  switch (refusal.reason) {
    case "unturnable":
      return text.unturnable(refusal.name);
    case "second-grid":
      return text.secondGrid;
    case "locked":
      return text.lockedContainer(refusal.container);
    case "depth":
      return text.tooDeep(refusal.name, MAX_DEPTH);
    case "group-depth":
      return text.groupTooDeep(MAX_DEPTH);
    case "group-size":
      return text.groupTooLarge;
    case "group-place":
      return text.groupTooFar;
    case "touch-areas":
      return strings.touch.tooMany(MAX_TOUCH_AREAS);
    case "ungroup":
      return text.ungroupedTooFar(refusal.name);
    case "placement":
      return placementText(refusal.element, refusal.layout, isNew);
  }
};

/** An element on its way into an automatic container. */
export interface Arrival {
  item: StudioItem;
  /**
   * Its size is settled: it comes from another automatic container with what it asks for
   * there, or it is new and gets the size of its package.
   */
  hasSize: boolean;
  /** The layout that it comes from. */
  from?: ContainerLayout;
}

/**
 * Puts elements into an automatic container at `index`, the end by default. They keep the size
 * that the user drew. Returns why they cannot go there; then nothing has changed.
 */
export const insertAt = (
  dashboard: Dashboard,
  arrivals: Arrival[],
  containerId: string,
  index: number | undefined,
  definitions: PrimitiveDefinition[]
): Refusal | undefined => {
  const arriving = arrivals.map(({ item }) => item);
  const refusal = insertionRefusal(
    dashboard,
    arriving,
    containerId,
    definitions,
    // Moved elements also come here. Whoever adds new ones has asked about them before.
    { isMove: true }
  );
  const container = containerOf(dashboard.items, containerId);
  if (refusal || !container) return refusal;
  const layout = containerLayoutOf(container.layoutRules ?? {});
  for (const { item, hasSize, from } of arrivals) {
    releaseSize(item, from, layout);
    if (!hasSize) keepDrawnSize(item, layout, definitions, dashboard.display);
    // The place is stored too, though the layout decides where the element is.
    keepInReach(item, dashboard.display, definitions);
  }
  container.children.splice(index ?? container.children.length, 0, ...arriving);
  return undefined;
};

/** A new element. An Inklet starts with the size of its package, whatever happens to that. */
export const newArrival = (
  item: StudioItem,
  widgets: WidgetDefinition[]
): Arrival => {
  if (item.kind !== "widget") return { item, hasSize: false };
  const definition = widgets.find(({ id }) => id === item.widget.type);
  const size = definition?.layout.defaultSize;
  if (size) item.widget.fallbackSize = { ...size };
  return { item, hasSize: true };
};

// --- where the elements of an automatic layout are ---------------------------------------

/** Where the backend has the elements of one dashboard that a layout places. */
export interface Places {
  bounds: Bounds;
  /** The middles of what primitives draw, if the picture has them. */
  pivots?: ComposePreviewResponse["itemPivots"];
  rotations?: ComposePreviewResponse["itemRotations"];
  /** The containers of the elements asked about, which store the places now. */
  freed: FreedContainer[];
}

/** Whether a container at any depth above `id`, or `id` itself, is placed by a layout. */
const isArranged = (items: StudioItem[], id: string): boolean =>
  ancestors(items, id).some(isAutomatic);

/** Whether a layout places an element itself, and not only something around it. */
export const isInLayout = (items: StudioItem[], id: string): boolean => {
  const parent = locate(items, id)?.parent;
  return parent !== undefined && isAutomatic(parent);
};

/** How the container around an element arranges it, if it is in one. */
export const layoutAround = (
  items: StudioItem[],
  id: string
): ContainerLayout | undefined => {
  const parent = locate(items, id)?.parent;
  return parent && containerLayoutOf(parent.layoutRules ?? {});
};

/** Whether what is stored for one of the elements does not say where it is. */
export const needPlaces = (items: StudioItem[], ids: string[]): boolean =>
  ids.some((id) => isArranged(items, id));

/**
 * Asks where the elements are. `picture` draws the dashboard, and `free` stores the places
 * of the elements of one container in it. Without a picture there is no answer.
 */
export const askForPlaces = async (
  { items }: Dashboard,
  ids: string[],
  picture: () => Promise<ComposePreviewResponse | undefined>,
  free: (containerId: string) => Promise<FreedContainer>
): Promise<Places | undefined> => {
  const parents = ids.flatMap((id) => {
    const parent = locate(items, id)?.parent;
    return parent && isAutomatic(parent) ? [parent.id] : [];
  });
  const [drawn, freed] = await Promise.all([
    picture(),
    Promise.all([...new Set(parents)].map(free)),
  ]);
  if (!drawn) return undefined;
  return { ...storedPlaces(drawn), freed };
};

/** A copy of an element that stores where it is on the upright display. */
const itemOnDisplay = (
  items: StudioItem[],
  id: string,
  { bounds, freed }: Places
): StudioItem | undefined => {
  const found = locate(items, id);
  if (!found) return undefined;
  const { parent } = found;
  const absolute = freed
    .find(({ container }) => container.id === parent?.id)
    ?.container.children.find((child) => child.id === id);
  const item = structuredClone(absolute ?? found.item);
  const origin = displayOrigin(items, parent?.id, bounds);
  translateItem(item, origin.x, origin.y);
  return item;
};

/** The same where what is stored says where everything is. Then the last picture is enough. */
export const storedPlaces = (picture?: PicturedTurns): Places => ({
  bounds: picture?.itemBounds ?? {},
  pivots: picture?.itemPivots,
  rotations: picture?.itemRotations,
  freed: [],
});

/** What the picture that places come from says about turns. */
export const pictureOf = (places: Places): PicturedTurns => ({
  itemBounds: places.bounds,
  itemPivots: places.pivots,
  itemRotations: places.rotations,
});

/** How far everything in a container is turned, with the container itself. */
export const degreesIn = (
  items: StudioItem[],
  container?: StudioItem
): number =>
  container
    ? [container, ...ancestors(items, container.id)].reduce(
        (sum, item) => sum + ownRotation(item),
        0
      )
    : 0;

/**
 * A new element as it is seen in a container, turned with it about its own middle. A paste takes
 * that angle off again, so that it has none of its own there.
 */
export const turnedWith = (
  items: StudioItem[],
  item: StudioItem,
  containerId: string | undefined
): StudioItem => {
  const degrees = degreesIn(items, containerOf(items, containerId));
  return degrees === 0 ? item : withRotation(item, wrapDegrees(degrees));
};

/**
 * The turn that counts for the places in a container. Without a frame of the container in the
 * picture only the angle is known. Then `item` turns where it is, and its place is a guess.
 */
const turnFor = (
  item: StudioItem,
  items: StudioItem[],
  containerId: string | undefined,
  picture: PicturedTurns
): Turn | undefined => {
  const known = turnInside(items, containerId, picture);
  const degrees = degreesIn(items, containerOf(items, containerId));
  if (known || degrees === 0) return known;
  return turnAbout(framePoint(itemBounds(item)), degrees);
};

/** Where an element of the display goes, and what is known about it there. */
interface Goal {
  containerId?: string;
  bounds?: Bounds;
  /** The turns around the element until now. */
  from?: Turn;
  /** The middle of what it draws. */
  middle?: Offset;
}

/** An element with its places on the upright display, as it has to be in a container. */
export const broughtInto = (
  items: StudioItem[],
  item: StudioItem,
  { containerId, bounds = {}, from, middle }: Goal,
  by: Offset = { x: 0, y: 0 }
): StudioItem => {
  const to = turnFor(item, items, containerId, { itemBounds: bounds });
  const arriving =
    from || to ? rehung(item, from ?? NO_TURN, to ?? NO_TURN, middle) : item;
  const origin = displayOrigin(items, containerId, bounds);
  const { x, y } = storedStep(to, by);
  translateItem(arriving, x - origin.x, y - origin.y);
  return arriving;
};

/**
 * An element as it is in another container, or at the top level, where it is seen as before but
 * for a move `by` some pixels. The dashboard does not change.
 */
export const broughtTo = (
  items: StudioItem[],
  itemId: string,
  containerId: string | undefined,
  places: Places = storedPlaces(),
  by?: Offset
): StudioItem | undefined => {
  const { bounds } = places;
  const item = itemOnDisplay(items, itemId, places);
  if (!item) return undefined;
  const picture = pictureOf(places);
  const parentId = locate(items, itemId)?.parent?.id;
  const from = turnFor(item, items, parentId, picture);
  const middle = inkMiddle(item, picture);
  return broughtInto(items, item, { containerId, bounds, from, middle }, by);
};

/** For a move of an element that has its new place already. */
const hasItsPlace = (): void => undefined;

/**
 * Leaves an item that was moved by hand in the container it was dropped on. Its place in there
 * can be too far away to be stored, and then it comes back as far as it has to.
 */
export const settleDrop = (
  dashboard: Dashboard,
  id: string,
  parentId: string | undefined,
  definitions: PrimitiveDefinition[],
  picture?: PicturedTurns
): void => {
  const { items } = dashboard;
  const parent = locate(items, id)?.parent;
  const item =
    parent?.id === parentId
      ? locate(items, id)?.item
      : broughtTo(items, id, parentId, storedPlaces(picture));
  if (!item) return;
  keepInReach(item, dashboard.display, definitions);
  replaceItem(dashboard, item);
  reparentByDrop(dashboard, id, parentId, hasItsPlace);
};

/** An element that was `id` in `items`, on its way into another container. */
export const arrivalFrom = (
  items: StudioItem[],
  id: string,
  item: StudioItem
): Arrival => ({
  item,
  hasSize: isInLayout(items, id),
  from: layoutAround(items, id),
});

// --- moving in the tree ------------------------------------------------------------------

/** A row that is dropped beside another one, or into it; an empty target is the top level. */
export interface TreeMove {
  itemId: string;
  targetId: string;
  edge: "before" | "after" | "inside";
  /** How far it was dragged on the canvas, which counts where nothing arranges it. */
  by?: Offset;
}

/** The container a move goes to, when it is not the one the element is in already. */
const newParent = (
  items: StudioItem[],
  { itemId, targetId, edge }: TreeMove
): { from?: ContainerItem; to?: ContainerItem } | undefined => {
  const found = locate(items, itemId);
  const to = containerOf(items, layerDestination(items, targetId, edge));
  if (!found || found.parent?.id === to?.id) return undefined;
  return { from: found.parent, to };
};

/** An element at the angle that keeps its look in `to`, or nothing if it cannot have that. */
const turnedFor = (
  items: StudioItem[],
  item: StudioItem,
  { from, to }: { from?: ContainerItem; to?: ContainerItem },
  definitions: PrimitiveDefinition[]
): StudioItem | undefined => {
  const before = { ...NO_TURN, degrees: degreesIn(items, from) };
  const after = { ...NO_TURN, degrees: degreesIn(items, to) };
  const angle = before.degrees - after.degrees;
  if (!canRehang(item, angle, definitions)) return undefined;
  return angle === 0 ? item : rehung(item, before, after);
};

/** Why an element cannot be moved there. */
export const moveRefusal = (
  dashboard: Dashboard,
  move: TreeMove,
  definitions: PrimitiveDefinition[]
): Refusal | undefined => {
  const item = locate(dashboard.items, move.itemId)?.item;
  const change = newParent(dashboard.items, move);
  if (!item || !change) return undefined;
  const arriving = turnedFor(dashboard.items, item, change, definitions);
  if (!arriving) return { reason: "unturnable", name: item.name };
  return insertionRefusal(dashboard, [arriving], change.to?.id, definitions, {
    isMove: true,
  });
};

/** Why elements cannot keep their look where everything is turned by another `angle`. */
const turnRefusal = (
  items: StudioItem[],
  angle: number,
  definitions: PrimitiveDefinition[]
): Refusal | undefined => {
  const item = items.find((one) => !canRehang(one, angle, definitions));
  return item && { reason: "unturnable", name: item.name };
};

/** Why elements cannot be copied: a copy has the angle that is seen on the display. */
export const copyRefusal = (
  dashboard: Dashboard,
  ids: string[],
  definitions: PrimitiveDefinition[]
): Refusal | undefined => {
  const { items } = dashboard;
  const refusals = topmost(dashboard, ids).flatMap((id) => {
    const { item, parent } = locate(items, id) ?? {};
    if (!item) return [];
    return turnRefusal([item], degreesIn(items, parent), definitions) ?? [];
  });
  return refusals.at(0);
};

/** Copies at the angle that they are seen at, as they have to be in a container. */
export const copiesFor = (
  { items }: Dashboard,
  copies: StudioItem[],
  containerId: string | undefined,
  definitions: PrimitiveDefinition[]
): StudioItem[] => {
  const to = containerOf(items, containerId);
  return copies.flatMap(
    (item) => turnedFor(items, item, { to }, definitions) ?? []
  );
};

/** Why a dashboard has no room for the touch areas of copies. */
export const areaRefusal = (
  dashboard: Dashboard,
  copies: StudioItem[]
): Refusal | undefined =>
  hasRoomForAreas(dashboard, copies) ? undefined : { reason: "touch-areas" };

/** Why copies, or a template, cannot go into a container. */
export const pasteRefusal = (
  dashboard: Dashboard,
  copies: StudioItem[],
  containerId: string | undefined,
  definitions: PrimitiveDefinition[]
): Refusal | undefined => {
  const { items } = dashboard;
  const angle = degreesIn(items, containerOf(items, containerId));
  const fitted = copiesFor(dashboard, copies, containerId, definitions);
  return (
    areaRefusal(dashboard, copies) ??
    turnRefusal(copies, angle, definitions) ??
    insertionRefusal(dashboard, fitted, containerId, definitions)
  );
};

/**
 * The settings from YAML that mean nothing to elements in a container, or at the top level.
 * `source` is what the elements come from.
 */
export const rulesLostIn = (
  arriving: StudioItem[],
  container: StudioItem | undefined,
  source: StudioItem[] = []
): LayoutPlan["discarded"] => {
  const mode = container && modeOf(container);
  return arriving.flatMap((item) =>
    customRules(item, layoutAround(source, item.id))
      .filter(({ key }) => isMisplacedRule(key, mode))
      .map((rule) => ({ item: item.name, rule }))
  );
};

/** The settings that a move in the tree would lose. */
export const rulesLostBy = (
  items: StudioItem[],
  move: TreeMove
): LayoutPlan["discarded"] => {
  const item = locate(items, move.itemId)?.item;
  const change = newParent(items, move);
  if (!item || !change?.from) return [];
  return rulesLostIn([item], change.to, items);
};

/** Whether a move has to know first where a layout has put things. */
export const moveNeedsPlaces = (
  items: StudioItem[],
  move: TreeMove
): boolean => {
  const change = newParent(items, move);
  if (!change || (change.to && isAutomatic(change.to))) return false;
  const ids = change.to ? [move.itemId, change.to.id] : [move.itemId];
  return needPlaces(items, ids);
};

/** Where a moved element goes in its new list, once it is out of the old one. */
const indexFor = (
  items: StudioItem[],
  { targetId, edge }: TreeMove
): number | undefined =>
  edge === "inside" ? undefined : slotBeside(items, targetId, edge)?.index;

const moveIntoLayout = (
  dashboard: Dashboard,
  move: TreeMove,
  to: ContainerItem,
  definitions: PrimitiveDefinition[]
): void => {
  const { items } = dashboard;
  const { item, parent: from } = locate(items, move.itemId) ?? {};
  const arriving = item && turnedFor(items, item, { from, to }, definitions);
  if (!arriving) return;
  const arrival = arrivalFrom(items, arriving.id, arriving);
  removeFromTree(dashboard, arriving.id);
  const index = indexFor(items, move);
  insertAt(dashboard, [arrival], to.id, index, definitions);
};

/**
 * Moves an element in the tree. In an absolute container it stays where it is on the display,
 * for which `places` is needed if a layout has placed something on the way.
 */
export const moveInTree = (
  dashboard: Dashboard,
  move: TreeMove,
  definitions: PrimitiveDefinition[],
  places?: Places
): void => {
  const { items } = dashboard;
  const { itemId, targetId, edge, by } = move;
  if (targetId && isWithin(items, targetId, itemId)) return;
  if (moveRefusal(dashboard, move, definitions)) return;
  const change = newParent(items, move);
  if (change?.to && isAutomatic(change.to)) {
    moveIntoLayout(dashboard, move, change.to, definitions);
    return;
  }
  if (!change && !by) {
    moveLayer(dashboard, itemId, targetId, edge);
    return;
  }
  const container = change ? change.to : locate(items, itemId)?.parent;
  const item = broughtTo(items, itemId, container?.id, places, by);
  if (!item) return;
  keepInReach(item, dashboard.display, definitions);
  replaceItem(dashboard, item);
  // One that stays in its container, which a layout has placed, keeps its order.
  if (change) moveLayer(dashboard, itemId, targetId, edge, hasItsPlace);
};
