import { codeFrom, messageFrom } from "./error-message";
import { wholeKilobytes } from "./kept-picture";
import { strings } from "./strings";

/** SVG drawings that are pasted as text or come from a file. The backend cleans them. */

/** In bytes, as in `svg_cleaning.py`. A much longer text would end the connection. */
const MAX_DRAWING_BYTES = 100_000;

/** For a drawing that is not even sent, with the code that the backend would give. */
const refusal = (code: string): Error =>
  Object.assign(new Error(code), { code });

/** The text as it is sent, unless it is too long. */
export const drawingText = (pasted: string): string => {
  const text = pasted.trim();
  if (new TextEncoder().encode(text).length > MAX_DRAWING_BYTES) {
    throw refusal("drawing_too_long");
  }
  return text;
};

export const readDrawing = async (file: Blob): Promise<string> => {
  if (file.size > MAX_DRAWING_BYTES) throw refusal("drawing_too_long");
  try {
    const bytes = await file.arrayBuffer();
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Something else than text in UTF-8, or a folder.
    throw refusal("drawing_no_text");
  }
};

/** Why a drawing cannot be used, in the language of the user. */
export const drawingFailure = (error: unknown, left: number): string => {
  const { reasons, noRoom, failed } = strings.svgDrawing;
  const code = codeFrom(error) ?? "";
  if (code === "image_too_large") return noRoom(wholeKilobytes(left));
  const sentences = new Map(Object.entries(reasons));
  return (
    sentences.get(code.replace(/^drawing_/, "")) ??
    failed(messageFrom(error, strings.photoPart.noAnswer))
  );
};

/** A sentence for each kind of thing that was left out. */
export const ignoredTexts = (ignored: string[]): string[] => {
  const { ignored: known } = strings.svgDrawing;
  const sentences = new Map(Object.entries(known));
  return ignored.map((part) => sentences.get(part) ?? known.other);
};

interface Size {
  width: number;
  height: number;
}

/** The size of a new element: that of the drawing, made to fit exactly into `room`. */
export const drawingFrame = (drawing: Size, room: Size): Size => {
  const scale = Math.min(
    room.width / drawing.width,
    room.height / drawing.height
  );
  const side = (length: number): number =>
    Math.max(1, Math.round(length * scale));
  return { width: side(drawing.width), height: side(drawing.height) };
};
