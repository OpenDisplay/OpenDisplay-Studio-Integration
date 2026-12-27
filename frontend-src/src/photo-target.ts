import type { PasteTarget } from "./clipboard";
import { itemBounds } from "./item-box";
import { definitionFor } from "./item-fields";
import { measuredBox, type PicturedDashboard } from "./measured-box";
import { isCutToFrame } from "./photo-part";
import { centerOf } from "./rotation";
import { wayOut } from "./seen-places";
import { displayBox } from "./selection-gesture";
import { roomLeft } from "./stored-limits";
import { strings } from "./strings";
import { findItem, isAutomatic, locate, type Offset } from "./tree";
import { turnBack, turnPoint } from "./turned-space";
import type {
  Dashboard,
  DlimgPrimitive,
  ItemBounds,
  PrimitiveItem,
  StudioItem,
} from "./types";

type Bounds = Record<string, ItemBounds>;

/** The entry of the library that a photo without an element becomes. */
export const PHOTO_ENTRY = "primitive:dlimg";
/** The field with the picture. */
export const PICTURE_KEY = "url";

const imageOf = (item: StudioItem | undefined): DlimgPrimitive | undefined =>
  item?.kind === "primitive" && item.primitive.type === "dlimg"
    ? item.primitive
    : undefined;

export const showsPicture = (item: StudioItem | undefined): boolean =>
  imageOf(item) !== undefined;

/** Why an element with a picture gets no other one now. */
export const photoRefusal = (item: StudioItem): string | undefined => {
  if (item.locked) return strings.photo.locked(item.name);
  if (item.expressions?.[PICTURE_KEY] !== undefined) {
    return strings.photo.template(item.name);
  }
  return undefined;
};

/** The picture of an element, as long as a photo can take its place. */
export const replaceablePicture = (
  item: StudioItem | undefined
): string | undefined =>
  item && !photoRefusal(item) ? imageOf(item)?.url : undefined;

const METHOD_KEY = "resize_method";
/** What the dialog has to know of a photo to show it as it is drawn. */
const SHOWN_BY_DIALOG = [PICTURE_KEY, METHOD_KEY, "rotate"];
const SIZE_KEYS = ["xsize", "ysize"];

/** A photo in whose element the user can choose the part that stays. */
export interface PhotoToCut {
  image: DlimgPrimitive;
  /** The size that the element is drawn with, also in an automatic layout. */
  frame: ItemBounds;
}

/** Why no part can be chosen. What a template gives is only known to the backend. */
const cutRefusal = (
  item: PrimitiveItem,
  { primitives }: PicturedDashboard
): string | undefined => {
  const { locked, partFromTemplate, fromTemplate } = strings.photoPart;
  const { expressions = {} } = item;
  if (item.locked) return locked;
  if ("focus_x" in expressions || "focus_y" in expressions) {
    return partFromTemplate;
  }
  const field = definitionFor(item, primitives)?.fields.find(
    ({ key }) => SHOWN_BY_DIALOG.includes(key) && key in expressions
  );
  return field && fromTemplate(field.label);
};

/** Whether the size comes from a template that is not in the last picture. */
const isSizeUnknown = (
  { id, expressions = {} }: PrimitiveItem,
  { preview }: PicturedDashboard
): boolean => {
  const drawn = findItem(preview?.composedFrom.items ?? [], id)?.expressions;
  const isMeasured = preview?.itemBounds[id] !== undefined;
  return SIZE_KEYS.some(
    (key) =>
      key in expressions && !(isMeasured && drawn?.[key] === expressions[key])
  );
};

/**
 * The photo of an element that is cut to fill its frame, or why its part cannot be chosen now.
 * Undefined for any other element.
 */
export const photoToCut = (
  scene: PicturedDashboard,
  itemId: string
): PhotoToCut | string | undefined => {
  const item = findItem(scene.dashboard.items, itemId);
  const image = imageOf(item);
  if (item?.kind !== "primitive" || !image) return undefined;
  const isMethodDriven = METHOD_KEY in (item.expressions ?? {});
  if (!isCutToFrame(image) && !isMethodDriven) return undefined;
  const refusal = cutRefusal(item, scene);
  if (refusal) return refusal;
  const frame = displayBox(scene.dashboard, itemId, (measured, arranged) =>
    measuredBox(scene, measured, arranged)
  );
  const hasRoom = frame && frame.width >= 1 && frame.height >= 1;
  if (!hasRoom || isSizeUnknown(item, scene)) {
    return strings.photoPart.noFrame;
  }
  return { image, frame };
};

/** The place in a dashboard where a photo was let go, for the element that it becomes there. */
export class PhotoSpot {
  private readonly image: StudioItem;
  private readonly target: PasteTarget;
  private readonly middle: Offset;
  /** The middle as it is stored in the container, which can move and turn meanwhile. */
  private readonly inside: Offset;
  private readonly isArranged: boolean;

  public constructor(
    { items }: Dashboard,
    image: StudioItem,
    target: PasteTarget,
    frames: Bounds
  ) {
    this.image = image;
    this.target = target;
    this.middle = centerOf(itemBounds(image));
    const way = wayOut(items, target.parentId, { itemBounds: frames });
    this.inside = turnPoint(turnBack(way), this.middle);
    this.isArranged = this.isInArranged(items);
  }

  private isInArranged(items: StudioItem[]): boolean {
    const container = findItem(items, this.target.parentId ?? "");
    return container !== undefined && isAutomatic(container);
  }

  /** How far the place has moved with its container, or undefined when it is gone. */
  public movedIn(dashboard: Dashboard, frames: Bounds): Offset | undefined {
    if (roomLeft(dashboard) < 1) return undefined;
    const { items } = dashboard;
    const { parentId, afterId, beforeId } = this.target;
    if (parentId && !findItem(items, parentId)) return undefined;
    if (this.isInArranged(items) !== this.isArranged) return undefined;
    const neighbour = beforeId ?? afterId;
    if (neighbour && locate(items, neighbour)?.parent?.id !== parentId) {
      return undefined;
    }
    const way = wayOut(items, parentId, { itemBounds: frames });
    const { x, y } = turnPoint(way, this.inside);
    const { middle } = this;
    return { x: Math.round(x - middle.x), y: Math.round(y - middle.y) };
  }

  /** The new element, whose photo keeps its proportions in whatever frame it gets. */
  public imageWith(picture: string): StudioItem {
    const item = structuredClone(this.image);
    const image = imageOf(item);
    if (image) Object.assign(image, { url: picture, resize_method: "cover" });
    return item;
  }
}
