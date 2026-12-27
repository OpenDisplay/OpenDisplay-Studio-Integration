/** The box that a text shrinks to; only Studio knows it (`exact_text.py`). */

import type {
  ItemBounds,
  Primitive,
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
