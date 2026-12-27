import type { Size } from "./display-shape";
import { clamp } from "./math";
import type { DlimgPrimitive, ItemBounds } from "./types";

/**
 * Which part of a photo stays when it is cut to fill its frame, worked out as the backend does
 * (`_filling` in `images.py`). Everything is in pixels of the photo as it stands after its turn.
 */

/** How much of what is cut off goes on the left and at the top, in percent. */
export interface PhotoPart {
  across: number;
  down: number;
}

const MIDDLE = 50;
export const MIDDLE_PART: PhotoPart = { across: MIDDLE, down: MIDDLE };

export interface PhotoView {
  /** The box around the turned photo. */
  photo: Size;
  /** How much of it stays. */
  part: Size;
  /** How far that can move. */
  room: { x: number; y: number };
}

/** Less than this is no choice, only the rounding of a photo that fits. */
const SMALLEST_ROOM = 0.5;

type PhotoLook = Pick<DlimgPrimitive, "resize_method" | "rotate">;

/** Whether a photo is cut to its frame, so that there is a part to choose. */
export const isCutToFrame = ({ resize_method: method }: PhotoLook): boolean =>
  method === "cover" || method === "crop";

const turned = ({ width, height }: Size, degrees: number): Size => {
  const angle = (degrees * Math.PI) / 180;
  const across = Math.abs(Math.cos(angle));
  const down = Math.abs(Math.sin(angle));
  return {
    width: width * across + height * down,
    height: width * down + height * across,
  };
};

/** `cover` scales the photo to its frame. `crop` does so only if it is too small for it. */
const partSize = (photo: Size, look: PhotoLook, frame: Size): Size => {
  const isSmaller = photo.width < frame.width && photo.height < frame.height;
  if (look.resize_method === "crop" && !isSmaller) {
    return {
      width: Math.min(photo.width, Math.trunc(frame.width)),
      height: Math.min(photo.height, Math.trunc(frame.height)),
    };
  }
  const scale = Math.max(
    frame.width / photo.width,
    frame.height / photo.height
  );
  return { width: frame.width / scale, height: frame.height / scale };
};

const roomFor = (whole: number, part: number): number =>
  whole - part < SMALLEST_ROOM ? 0 : whole - part;

/** What there is to choose of an upright photo in the frame that its element is drawn with. */
export const photoView = (
  size: Size,
  look: PhotoLook,
  frame: Size
): PhotoView => {
  const photo = turned(size, look.rotate);
  const part = partSize(photo, look, frame);
  const room = {
    x: roomFor(photo.width, part.width),
    y: roomFor(photo.height, part.height),
  };
  return { photo, part, room };
};

export const partBox = (
  { part, room }: PhotoView,
  { across, down }: PhotoPart
): ItemBounds => ({
  x: (room.x * across) / 100,
  y: (room.y * down) / 100,
  ...part,
});

const percent = (value: number): number =>
  Math.round(clamp(value, 0, 100) * 10) / 10;

/** The part after so many percent more. A side without room keeps what it has. */
export const steppedPart = (
  { room }: PhotoView,
  { across, down }: PhotoPart,
  dx: number,
  dy: number
): PhotoPart => ({
  across: room.x > 0 ? percent(across + dx) : across,
  down: room.y > 0 ? percent(down + dy) : down,
});

/** The part after it was dragged by so many pixels of the photo. */
export const draggedPart = (
  view: PhotoView,
  part: PhotoPart,
  dx: number,
  dy: number
): PhotoPart => {
  const { x, y } = view.room;
  return steppedPart(view, part, (dx / x) * 100, (dy / y) * 100);
};

export const storedPart = (image: DlimgPrimitive): PhotoPart => {
  const { focus_x: across = MIDDLE, focus_y: down = MIDDLE } = image;
  return { across, down };
};

/** Stores a part. The middle is what every photo has without one, so it is never stored. */
export const storePart = (image: DlimgPrimitive, part: PhotoPart): void => {
  const { across, down } = storedPart(image);
  if (across === part.across && down === part.down) return;
  delete image.focus_x;
  delete image.focus_y;
  if (part.across !== MIDDLE) image.focus_x = part.across;
  if (part.down !== MIDDLE) image.focus_y = part.down;
};
