import {
  arrivalFrom,
  broughtInto,
  broughtTo,
  copiesFor,
  degreesIn,
  pasteRefusal,
  pictureOf,
  insertAt,
  isInLayout,
  needPlaces,
  storedPlaces,
  type Places,
} from "./automatic-children";
import { entryFor } from "./canvas-frames";
import { boundingBox } from "./container-ops";
import { freeName } from "./dashboards";
import { isKnownBinding } from "./entity-rules";
import { itemBounds, keepInReach, translateItem } from "./geometry";
import { createId } from "./ids";
import { definitionFor } from "./item-fields";
import { defaultItemName, itemType } from "./item-names";
import {
  countedRotation,
  inkMiddle,
  ownSeenBox,
  seenBoxOf,
  type PicturedTurns,
} from "./seen-places";
import { sizeLimit } from "./primitives";
import { centerOf } from "./rotation";
import {
  absoluteBox,
  allItems,
  isAutomatic,
  isContainer,
  locate,
  outermost,
  topmost,
  type Offset,
} from "./tree";
import { isTurned, NO_TURN, storedStep } from "./turned-space";
import type {
  Dashboard,
  ItemBounds,
  PrimitiveDefinition,
  StudioItem,
} from "./types";

/** How far a pasted or duplicated copy is moved from the original, in pixels. */
export const COPY_OFFSET = 8;

/**
 * Elements taken with Copy or Cut: deep copies whose coordinates are display
 * coordinates, so they land in the same place whatever container they are pasted into.
 */
export interface ClipboardData {
  items: StudioItem[];
  /**
   * The dashboard they were taken from, when an automatic layout placed one of them. The
   * items are as they are stored in it then, which does not say where they are on the
   * display. `withPlaces` finds that out, and only an absolute container needs it.
   */
  source?: Dashboard;
  /**
   * The boxes of items at a quarter turn as they are seen, from where `itemBounds` begins.
   * Only the picture that they were copied from knows how large a text is.
   */
  seen?: Record<string, ItemBounds>;
  /**
   * How far the middle of what a primitive draws is from that of its box, which only the picture
   * knows. It counts in something turned.
   */
  ink?: Record<string, Offset>;
  /** The copies are called as the items, as a template or a file is known by its name. */
  keepsNames?: boolean;
}

/** No place can be stored farther away than this, on the largest display. */
const FARTHEST = sizeLimit(4096);

const isDistance = (value: unknown): boolean =>
  typeof value === "number" && Math.abs(value) <= FARTHEST;

/** Whether every offset that comes from another window is one. */
export const areOffsets = (value: unknown): value is Record<string, Offset> =>
  typeof value === "object" &&
  value !== null &&
  Object.values(value).every(
    (one: Partial<Offset> | null) => isDistance(one?.x) && isDistance(one?.y)
  );

/** Whether an element shows something that this version of Studio does not know, so cannot save. */
export const hasUnknownBindings = (
  items: StudioItem[],
  definitions: PrimitiveDefinition[]
): boolean =>
  allItems(items).some((item) => {
    const fields =
      item.kind === "primitive"
        ? (definitionFor(item, definitions)?.fields ?? [])
        : [];
    return Object.entries(item.bindings ?? {}).some(
      ([key, binding]) => !isKnownBinding(key, binding, fields)
    );
  });

const seenBoxes = (
  items: StudioItem[],
  picture?: PicturedTurns
): ClipboardData["seen"] =>
  Object.fromEntries(
    items.flatMap((item) => {
      if (countedRotation(item, picture) === 0) return [];
      const { x, y } = itemBounds(item);
      const seen = seenBoxOf(item, picture);
      return [[item.id, absoluteBox(seen, { x: -x, y: -y })]];
    })
  );

const inkOffsets = (
  items: StudioItem[],
  picture: PicturedTurns
): Record<string, Offset> =>
  Object.fromEntries(
    items.flatMap((item) => {
      if (item.kind !== "primitive") return [];
      const ink = inkMiddle(item, picture);
      const middle = centerOf(itemBounds(item));
      return [[item.id, { x: ink.x - middle.x, y: ink.y - middle.y }]];
    })
  );

/** Copies the selection as it is seen on the display, with everything inside each element. */
export const copyItems = (
  dashboard: Dashboard,
  ids: string[],
  picture?: PicturedTurns
): ClipboardData => {
  const copied = topmost(dashboard, ids);
  const places = storedPlaces(picture);
  const items = copied.flatMap(
    (id) => broughtTo(dashboard.items, id, undefined, places) ?? []
  );
  const data = {
    items,
    seen: seenBoxes(items, picture),
    ...(picture ? { ink: inkOffsets(items, picture) } : {}),
  };
  return needPlaces(dashboard.items, copied)
    ? { ...data, source: structuredClone(dashboard) }
    : data;
};

/** The clipboard with its elements where they were on the display they were taken from. */
export const withPlaces = (
  { source, ...data }: ClipboardData,
  places: Places
): ClipboardData => {
  if (!source) return data;
  const items = data.items.flatMap(
    ({ id }) => broughtTo(source.items, id, undefined, places) ?? []
  );
  const picture = pictureOf(places);
  const seen = seenBoxes(items, picture);
  return { ...data, items, seen, ink: inkOffsets(items, picture) };
};

/** Gives an element, and everything in it, new ids and the next default names. */
const renew = (item: StudioItem, pool: StudioItem[]): void => {
  item.id = createId();
  item.name = defaultItemName(pool, itemType(item));
  pool.push(item);
  if (isContainer(item)) {
    for (const child of item.children) renew(child, pool);
  }
};

/** Prepares a copy for its new dashboard: with its name, or the one of a copy, or a new one. */
const settle = (
  copy: StudioItem,
  pool: StudioItem[],
  { language }: Dashboard,
  keepsNames = false
): void => {
  const name = keepsNames ? freeName(copy, pool, language) : undefined;
  renew(copy, pool);
  if (name !== undefined) copy.name = name;
};

/** Where a paste goes: into a container, or next to an element, or at the top level. */
export interface PasteTarget {
  parentId?: string;
  /** Put the copies directly after this element. */
  afterId?: string;
  /** Put the copies directly before this element. */
  beforeId?: string;
}

/**
 * Where to paste, given the selection: into the selected container, else next to the
 * selected element in its container, else at the top level. A group is not pasted into;
 * that needs it entered.
 */
export const pasteTarget = (
  dashboard: Dashboard,
  selection: string[]
): PasteTarget => {
  const mainId = selection.at(-1);
  const found = mainId ? locate(dashboard.items, mainId) : undefined;
  if (!found) return {};
  if (found.item.kind === "container" && !found.item.grouped) {
    return { parentId: found.item.id };
  }
  return { parentId: found.parent?.id, afterId: found.item.id };
};

/**
 * The same for something from the library. It does not go into anything turned by a click, but
 * beside the outermost of that.
 */
export const targetOfNew = (
  dashboard: Dashboard,
  selection: string[]
): PasteTarget => {
  const turned = outermost(dashboard.items, selection.at(-1) ?? "", isTurned);
  if (!turned) return pasteTarget(dashboard, selection);
  const parentId = locate(dashboard.items, turned.id)?.parent?.id;
  return { parentId, afterId: turned.id };
};

/** The same for a template, which can go into something turned where that takes it. */
export const targetOfTemplate = (
  dashboard: Dashboard,
  selection: string[],
  template: StudioItem,
  definitions: PrimitiveDefinition[]
): PasteTarget => {
  const target = pasteTarget(dashboard, selection);
  const { parentId } = target;
  return pasteRefusal(dashboard, [template], parentId, definitions)
    ? targetOfNew(dashboard, selection)
    : target;
};

const listOf = (
  dashboard: Dashboard,
  parentId: string | undefined
): StudioItem[] => {
  const parent = parentId ? locate(dashboard.items, parentId)?.item : undefined;
  return parent && isContainer(parent) ? parent.children : dashboard.items;
};

/** Where the copies go in the list of the target. */
const indexFor = (
  list: StudioItem[],
  { afterId, beforeId }: PasteTarget
): number => {
  const before = list.findIndex(({ id }) => id === beforeId);
  if (before >= 0) return before;
  const after = list.findIndex(({ id }) => id === afterId);
  return after >= 0 ? after + 1 : list.length;
};

/** Whether a paste has to know first where a layout has put things. */
export const pasteNeedsPlaces = (
  dashboard: Dashboard,
  data: ClipboardData,
  { parentId }: PasteTarget
): boolean => {
  if (!parentId) return data.source !== undefined;
  const parent = locate(dashboard.items, parentId)?.item;
  if (parent && isAutomatic(parent)) return false;
  return data.source !== undefined || needPlaces(dashboard.items, [parentId]);
};

/** How far the copies are moved, or where on the display their box starts. */
export type PastePlacement = { delta: Offset } | { anchor: Offset };

/**
 * How far something that comes to a place of its own is moved, so that it does not cover
 * exactly what is there: the same template can be inserted several times.
 */
export const besideOthers = (
  dashboard: Dashboard,
  item: StudioItem
): Offset => {
  const { x, y } = itemBounds(item);
  const taken = new Set(
    dashboard.items.map((other) => {
      const place = itemBounds(other);
      return `${place.x},${place.y}`;
    })
  );
  let by = 0;
  while (taken.has(`${x + by},${y + by}`)) by += COPY_OFFSET;
  return { x: by, y: by };
};

/** The box around everything on the clipboard as it is seen, on the display. */
export const clipboardBox = ({
  items,
  seen,
}: ClipboardData): ItemBounds | undefined => {
  const boxOf = (item: StudioItem): ItemBounds => {
    const upright = itemBounds(item);
    const known = entryFor(seen, item.id);
    if (known) return absoluteBox(known, upright);
    // Something copied has a box for each quarter turn. A group from a file has none.
    return seen ? upright : ownSeenBox(item, upright);
  };
  return items.length > 0 ? boundingBox(items.map(boxOf)) : undefined;
};

/**
 * Pastes the clipboard. The copies are moved by `delta` (or so that their box starts at
 * `anchor`), get new ids and names, and are selected by the caller from the returned ids.
 * `bounds` is where the layouts of the dashboard have put things.
 */
export const pasteItems = (
  dashboard: Dashboard,
  data: ClipboardData,
  target: PasteTarget,
  placement: PastePlacement,
  definitions: PrimitiveDefinition[],
  bounds: Record<string, ItemBounds> = {}
): string[] => {
  const box = clipboardBox(data);
  if (!box) return [];
  // The pointer can be between two pixels, but an element cannot.
  const delta =
    "anchor" in placement
      ? {
          x: Math.round(placement.anchor.x - box.x),
          y: Math.round(placement.anchor.y - box.y),
        }
      : placement.delta;
  const { parentId: containerId } = target;
  const pool = allItems(dashboard.items);
  const copies = data.items.map((source) => {
    const moved = structuredClone(source);
    translateItem(moved, delta.x, delta.y);
    const middle = centerOf(itemBounds(moved));
    const ink = entryFor(data.ink, source.id) ?? { x: 0, y: 0 };
    const copy = broughtInto(dashboard.items, moved, {
      ...{ containerId, bounds },
      middle: { x: middle.x + ink.x, y: middle.y + ink.y },
    });
    // Each on its own, as in the tree: one that a layout has pushed far out moves alone.
    keepInReach(copy, dashboard.display, definitions);
    settle(copy, pool, dashboard, data.keepsNames);
    return copy;
  });
  const list = listOf(dashboard, target.parentId);
  list.splice(indexFor(list, target), 0, ...copies);
  return copies.map(({ id }) => id);
};

/**
 * Pastes the clipboard into a container that arranges its elements. The copies have no place
 * of their own there, but keep what they asked for in another such container. Nothing is
 * pasted when the container cannot take one of them.
 */
export const pasteIntoLayout = (
  dashboard: Dashboard,
  { items, source, keepsNames }: ClipboardData,
  target: PasteTarget,
  definitions: PrimitiveDefinition[]
): string[] => {
  if (!target.parentId) return [];
  const pool = allItems(dashboard.items);
  const { parentId } = target;
  const fitted = copiesFor(dashboard, items, parentId, definitions);
  const arrivals = fitted.map((original) => {
    const item = structuredClone(original);
    settle(item, pool, dashboard, keepsNames);
    return arrivalFrom(source?.items ?? [], original.id, item);
  });
  const index = indexFor(listOf(dashboard, target.parentId), target);
  const refusal = insertAt(
    dashboard,
    arrivals,
    target.parentId,
    index,
    definitions
  );
  return refusal ? [] : arrivals.map(({ item }) => item.id);
};

/**
 * Duplicates the selection: each copy goes directly after its original, in the same
 * container, and is moved by `COPY_OFFSET` on the display where the elements have places of
 * their own.
 * Returns the ids of the copies.
 */
export const duplicateItems = (
  dashboard: Dashboard,
  ids: string[],
  definitions: PrimitiveDefinition[]
): string[] => {
  const pool = allItems(dashboard.items);
  return topmost(dashboard, ids).flatMap((id) => {
    const found = locate(dashboard.items, id);
    if (!found) return [];
    const copy = structuredClone(found.item);
    if (!isInLayout(dashboard.items, id)) {
      const offset = { x: COPY_OFFSET, y: COPY_OFFSET };
      const degrees = degreesIn(dashboard.items, found.parent);
      const { x, y } = storedStep({ ...NO_TURN, degrees }, offset);
      translateItem(copy, x, y);
      keepInReach(copy, dashboard.display, definitions);
    }
    renew(copy, pool);
    found.siblings.splice(found.siblings.indexOf(found.item) + 1, 0, copy);
    return [copy.id];
  });
};

/** The box of an element on the display, for placing a paste at the pointer. */
export const displayBoxOf = (
  dashboard: Dashboard,
  id: string
): ItemBounds | undefined => {
  const found = locate(dashboard.items, id);
  return found ? absoluteBox(itemBounds(found.item), found.offset) : undefined;
};
