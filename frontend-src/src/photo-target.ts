import { strings } from "./strings";
import type { DlimgPrimitive, StudioItem } from "./types";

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

/** Gives a new element its photo, which keeps its proportions in whatever frame it gets. */
export const showPhoto = (item: StudioItem, picture: string): void => {
  const image = imageOf(item);
  if (!image) return;
  image.url = picture;
  image.resize_method = "cover";
};
