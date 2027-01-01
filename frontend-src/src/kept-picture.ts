import { codeFrom, messageFrom } from "./error-message";
import { strings } from "./strings";
import { allItems } from "./tree";
import type { Dashboard, StudioItem } from "./types";

/** Pictures that are kept in the dashboard itself, as text in the address of their Image. */

/** The most characters that all of them have together (`validation.py`). */
const MAX_KEPT_LENGTH = 400_000;
/** So that what a picture has and what is left add up to the round limit. */
const CHARACTERS_IN_KB = 1000;

export const isKeptPicture = (address: string): boolean =>
  /^\s*data:/i.test(address);

const keptLength = (item: StudioItem): number => {
  if (item.kind !== "primitive" || item.primitive.type !== "dlimg") return 0;
  const { url } = item.primitive;
  return isKeptPicture(url) ? url.trim().length : 0;
};

/** How many characters the pictures can still have, counted as the backend does (`items.py`). */
export const charactersLeft = ({ items }: Dashboard): number =>
  allItems(items).reduce(
    (left, item) => Math.max(0, left - keptLength(item)),
    MAX_KEPT_LENGTH
  );

export const wholeKilobytes = (length: number): string =>
  String(Math.floor(length / CHARACTERS_IN_KB));

/** How large the picture of an element is and what is left, if it is kept in the dashboard. */
export const keptSizeText = (
  dashboard: Dashboard,
  item: StudioItem
): string => {
  const size = Math.ceil(keptLength(item) / CHARACTERS_IN_KB);
  const left = wholeKilobytes(charactersLeft(dashboard));
  return size > 0 ? strings.keptPicture.size(String(size), left) : "";
};

export const noRoomText = (left: number): string =>
  strings.keptPicture.tooLarge(wholeKilobytes(left));

/** Why the backend gave no picture, in the language of the user as far as it is known. */
export const keepFailure = (error: unknown, left: number): string => {
  if (codeFrom(error) === "image_too_large") return noRoomText(left);
  const { failed, noAnswer } = strings.photoPart;
  return failed(messageFrom(error, noAnswer));
};
