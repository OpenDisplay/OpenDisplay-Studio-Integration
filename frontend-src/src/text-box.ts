/** The box that a text shrinks to; only Studio knows it (`exact_text.py`). */

import type { Primitive, TextPrimitive } from "./types";

/** A text with a box of its own. Its `max_width` is the width, if it has one. */
type BoxedText = TextPrimitive & { fit_height: number };

export const hasTextBox = (primitive: Primitive): primitive is BoxedText =>
  primitive.type === "text" && typeof primitive.fit_height === "number";
