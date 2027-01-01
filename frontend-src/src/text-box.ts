/** The box that a text shrinks to; only Studio knows it (`exact_text.py`). */

import type {
  ItemBounds,
  Primitive,
  PrimitiveDefinition,
  PrimitiveItem,
  StudioItem,
  TextPrimitive,
} from "./types";

/** A text with a box of its own. Its `max_width` is the width, if it has one. */
type BoxedText = TextPrimitive & { fit_height: number };

export const hasTextBox = (primitive: Primitive): primitive is BoxedText =>
  primitive.type === "text" && typeof primitive.fit_height === "number";

/** The same for an item, where a template alone can also give the text its box. */
export const isBoxedText = (
  item: StudioItem
): item is PrimitiveItem & { primitive: TextPrimitive } =>
  item.kind === "primitive" &&
  item.primitive.type === "text" &&
  (hasTextBox(item.primitive) || item.expressions?.fit_height !== undefined);

/** The primitive with the sides that a template gives its box, which only the picture knows. */
export const withDrawnBox = (
  { primitive, expressions }: PrimitiveItem,
  drawn?: ItemBounds
): Primitive => {
  if (!drawn || !hasTextBox(primitive)) return primitive;
  const { max_width: width, fit_height: height } = expressions ?? {};
  return {
    ...primitive,
    max_width: width === undefined ? primitive.max_width : drawn.width,
    fit_height: height === undefined ? primitive.fit_height : drawn.height,
  };
};

/** The smallest size at first: smaller letters are hard to read on such displays. */
const READABLE_SIZE = 12;

/** What a text stores that begins to shrink: a box in which it stays as it is `drawn` now. */
export const boxAround = (
  { primitive, expressions }: PrimitiveItem,
  drawn: ItemBounds,
  { fields }: PrimitiveDefinition
): Partial<TextPrimitive> | undefined => {
  if (primitive.type !== "text") return undefined;
  const { size } = primitive;
  const letters = expressions?.size === undefined ? size : drawn.height;
  // What a template gives is only known to the backend, so there is room for any outline.
  const widest = fields.find(({ key }) => key === "stroke_width")?.max;
  const stroke = expressions?.stroke_width ? widest : primitive.stroke_width;
  // The backend also counts the space after the last letter, which is not in `drawn`.
  const width = Math.ceil(
    drawn.width + letters / 8 + 2 + 2 * Number(stroke ?? 0)
  );
  return {
    max_width: primitive.max_width ?? width,
    fit_height: Math.ceil(drawn.height),
    min_size: Math.min(size, READABLE_SIZE),
  };
};

/** What a text no longer has that stops shrinking. The width stays, as its wrap width. */
export const NO_BOX = { fit_height: null, min_size: null };
