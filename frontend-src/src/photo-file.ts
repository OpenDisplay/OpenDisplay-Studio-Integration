import { createId } from "./ids";

/** Home Assistant takes 20 MB, but Studio draws no larger file (`images.py`). */
export const MAX_PHOTO_BYTES = 16 * 1024 * 1024;

/** The kinds of picture that Studio draws and a browser knows, by the end of the name. */
const PHOTO_TYPES = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
} as const;

type PhotoExtension = keyof typeof PHOTO_TYPES;

/** Without HEIC, so that an iPhone may turn its own kind of photo into a JPEG. */
export const PHOTO_ACCEPT = Object.values(PHOTO_TYPES).join(",");

/** Why a file is not sent at all. */
export type PhotoProblem =
  "tooLarge" | "heic" | "notAPhoto" | "damaged" | "unreadable";

/** The first letters of a file, by their place in it, that tell its kind. */
const MARKS: Array<[PhotoExtension | "heic", RegExp]> = [
  ["jpg", /^\xff\xd8\xff/],
  ["png", /^\x89PNG/],
  ["gif", /^GIF8/],
  ["bmp", /^BM/],
  ["webp", /^RIFF[^]{4}WEBP/],
  ["heic", /^[^]{4}ftyp(hei|hev|mif1|msf1)/],
];
const LONGEST_MARK = 12;

/** Long enough to recognize a photo, and short enough for every file system. */
const MAX_NAME_LENGTH = 40;
const RANDOM_LENGTH = 8;

/**
 * A name that no other upload has: Home Assistant replaces a file of the same name without
 * asking, and phones call every photo `image.jpg`. Only letters, digits, `-` and `_` of the old
 * name stay, so that it is a safe part of a path and of an address.
 */
export const photoName = (
  original: string,
  extension: string,
  random = createId()
): string => {
  const stem = original
    .normalize("NFC")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const short = [...stem].slice(0, MAX_NAME_LENGTH).join("");
  const name = short.replace(/^-+|-+$/g, "") || "photo";
  return `${name}-${random.slice(0, RANDOM_LENGTH)}.${extension}`;
};

/** Whether the browser can read all of a photo. It keeps no large picture of it. */
const isWhole = async (photo: File): Promise<boolean> => {
  try {
    const size = { resizeWidth: 1, resizeHeight: 1 };
    (await createImageBitmap(photo, size)).close();
    return true;
  } catch {
    return false;
  }
};

/**
 * The file as it is sent, with its new name, or why it cannot be. What is in the file tells its
 * kind, because Studio looks there too, and a photo can have the wrong ending.
 */
export const preparePhoto = async (
  file: File
): Promise<File | PhotoProblem> => {
  let start: string;
  try {
    const bytes = await file.slice(0, LONGEST_MARK).arrayBuffer();
    start = String.fromCharCode(...new Uint8Array(bytes));
  } catch {
    // A folder can be dropped like a file.
    return "unreadable";
  }
  const kind = MARKS.find(([, mark]) => mark.test(start))?.[0];
  if (!kind) return "notAPhoto";
  if (kind === "heic") return "heic";
  if (file.size > MAX_PHOTO_BYTES) return "tooLarge";
  const photo = new File([file], photoName(file.name, kind), {
    type: PHOTO_TYPES[kind],
  });
  return (await isWhole(photo)) ? photo : "damaged";
};
