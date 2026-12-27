import type { PasteTarget } from "./clipboard";
import { roomLeft } from "./stored-limits";
import { strings } from "./strings";
import {
  displayOrigin,
  findItem,
  isAutomatic,
  locate,
  type Offset,
} from "./tree";
import type {
  Dashboard,
  DlimgPrimitive,
  ItemBounds,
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

/** The place in a dashboard where a photo was let go, for the element that it becomes there. */
export class PhotoSpot {
  private readonly image: StudioItem;
  private readonly target: PasteTarget;
  private readonly origin: Offset;
  private readonly isArranged: boolean;

  public constructor(
    { items }: Dashboard,
    image: StudioItem,
    target: PasteTarget,
    frames: Bounds
  ) {
    this.image = image;
    this.target = target;
    this.origin = displayOrigin(items, target.parentId, frames);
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
    const { x, y } = displayOrigin(items, parentId, frames);
    return { x: x - this.origin.x, y: y - this.origin.y };
  }

  /** The new element, whose photo keeps its proportions in whatever frame it gets. */
  public imageWith(picture: string): StudioItem {
    const item = structuredClone(this.image);
    const image = imageOf(item);
    if (image) Object.assign(image, { url: picture, resize_method: "cover" });
    return item;
  }
}
