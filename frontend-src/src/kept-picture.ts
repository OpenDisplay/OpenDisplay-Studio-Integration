import { codeFrom, messageFrom } from "./error-message";
import { strings } from "./strings";
import { allItems } from "./tree";
import type { Dashboard, StudioItem } from "./types";

/** Pictures that are kept in the dashboard itself, as text in the address of their Image. */

/** The most characters that all of them have together (`validation.py`). */
export const MAX_KEPT_LENGTH = 400_000;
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
export const charactersLeft = ({ items }: Dashboard): number => {
  const lengths = allItems(items).map(keptLength);
  const used = lengths.reduce((sum, length) => sum + length, 0);
  return Math.max(0, MAX_KEPT_LENGTH - used);
};

const wholeKilobytes = (length: number): string =>
  String(Math.floor(length / CHARACTERS_IN_KB));

export const keptSizeText = (address: string, left: number): string =>
  strings.keptPicture.size(
    String(Math.ceil(address.length / CHARACTERS_IN_KB)),
    wholeKilobytes(left)
  );

export const noRoomText = (left: number): string =>
  strings.keptPicture.tooLarge(wholeKilobytes(left));

/** Why the backend gave no picture, in the language of the user as far as it is known. */
export const keepFailure = (error: unknown, left: number): string => {
  if (codeFrom(error) === "image_too_large") return noRoomText(left);
  const { failed, noAnswer } = strings.photoPart;
  return failed(messageFrom(error, noAnswer));
};
