import { describe, expect, it } from "vitest";
import { resetPrimitiveFields, updatePrimitiveFields } from "./dashboard-ops";
import { canShrink } from "./item-fields";
import { drawnBox } from "./measured-box";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions,
  primitiveItem,
} from "./test-support";
import { boxAround, isBoxedText, NO_BOX } from "./text-box";
import type { PreviewState, PrimitiveItem, RenderWarning } from "./types";

const definition = primitiveDefinitions.find(({ type }) => type === "text")!;
const DRAWN = { x: 10, y: 20, width: 100, height: 29 };

const text = (values: Record<string, unknown> = {}): PrimitiveItem =>
  primitiveItem("text", "t", { size: 32, ...values });

describe("switching on a text that shrinks", () => {
  // Without room for the space after the last letter, the text would shrink at once.
  it.each([
    ["a line", text(), DRAWN, [106, 29, 12]],
    ["an outline", text({ stroke_width: 3 }), DRAWN, [112, 29, 12]],
    ["a wrap width", text({ max_width: 180 }), DRAWN, [180, 29, 12]],
    // Letters that hang out of a display stay as they are.
    ["a long line", text(), { ...DRAWN, width: 1200 }, [1206, 29, 12]],
    ["small letters", text({ size: 8 }), DRAWN, [103, 29, 8]],
  ])("puts the box around %s", (_what, item, drawn, sides) => {
    const [max_width, fit_height, min_size] = sides;
    expect(boxAround(item, drawn, definition)).toEqual({
      max_width,
      fit_height,
      min_size,
    });
  });

  it("goes by the drawn letters if a template gives their size", () => {
    const item = text({ size: 6 });
    item.expressions = { size: "{{ 90 }}" };
    const drawn = { ...DRAWN, height: 80 };
    expect(boxAround(item, drawn, definition)?.max_width).toBe(112);
  });

  it("has room for any outline if a template gives it", () => {
    const item = text({ stroke_width: 0 });
    item.expressions = { stroke_width: "{{ 9 }}" };
    expect(boxAround(item, DRAWN, definition)?.max_width).toBe(106 + 2 * 16);
  });

  it("needs a picture of the text as it is now", () => {
    const before = dashboardWith([containerItem("box", [text()])]);
    const picture = (values: Partial<PreviewState> = {}) =>
      ({
        composedFrom: before,
        itemBounds: { t: DRAWN },
        warnings: [],
        ...values,
      }) as unknown as PreviewState;
    const failed = { code: "expression_failed", itemId: "t" } as RenderWarning;
    const edited = dashboardWith([containerItem("box", [text({ size: 40 })])]);
    const hidden = dashboardWith([
      { ...containerItem("box", [text()]), hidden: true },
    ]);

    expect(drawnBox(before, picture(), "t")).toEqual(DRAWN);
    expect(drawnBox(before, undefined, "t")).toBeUndefined();
    expect(drawnBox(edited, picture(), "t")).toBeUndefined();
    expect(
      drawnBox(hidden, picture({ composedFrom: hidden }), "t")
    ).toBeUndefined();
    expect(
      drawnBox(before, picture({ warnings: [failed] }), "t")
    ).toBeUndefined();
  });

  it("is possible for a text only", () => {
    const able = primitiveDefinitions.filter(({ type }) =>
      canShrink(primitiveItem(type, "t"), primitiveDefinitions)
    );
    expect(able.map(({ type }) => type)).toEqual(["text"]);
  });
});

describe("switching off a text that shrinks", () => {
  it("leaves an ordinary text, also after a template for its box", () => {
    const item = text();
    const before = structuredClone(item);
    const dashboard = dashboardWith([item]);
    const box = boxAround(item, DRAWN, definition)!;
    updatePrimitiveFields(dashboard, item.id, box, primitiveDefinitions);
    expect(item.primitive).toMatchObject(box);
    item.expressions = {
      size: "{{ 40 }}",
      fit_height: "{{ 41 }}",
      min_size: "{{ 9 }}",
    };

    resetPrimitiveFields(dashboard, item.id, NO_BOX, primitiveDefinitions);

    expect(isBoxedText(item)).toBe(false);
    expect(item).toEqual({
      ...before,
      primitive: { ...before.primitive, max_width: 106 },
      expressions: { size: "{{ 40 }}" },
    });
  });
});
