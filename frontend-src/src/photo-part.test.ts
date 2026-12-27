import { describe, expect, it } from "vitest";
import cases from "../../tests/fixtures/photo_parts.json";
import {
  resetPrimitiveFields,
  setPhotoPart,
  setPrimitiveField,
} from "./dashboard-ops";
import {
  chosenPart,
  draggedPart,
  MIDDLE_PART,
  partBox,
  photoView,
  steppedPart,
} from "./photo-part";
import { photoToCut } from "./photo-target";
import { loadPrimitiveDefinitions } from "./primitive-definitions";
import { dashboardWith, primitiveItem } from "./test-support";
import type { DlimgPrimitive } from "./types";

const definitions = loadPrimitiveDefinitions();

const viewOf = (
  method: string,
  [width, height]: number[],
  rotate = 0,
  photo = { width: 200, height: 100 }
) =>
  photoView(
    photo,
    { resize_method: method as DlimgPrimitive["resize_method"], rotate },
    { width, height }
  );

const imageWith = (values: Record<string, unknown>) =>
  dashboardWith([
    primitiveItem("dlimg", "i", { resize_method: "cover", ...values }),
  ]);

const chosenIn = ({ items: [item] }: ReturnType<typeof dashboardWith>) =>
  item.kind === "primitive"
    ? Object.entries(item.primitive).filter(
        ([key]) => key.startsWith("focus_") || key === "brightness"
      )
    : [];

describe("the part of a photo in the dialog", () => {
  // `tests/test_photo_focus.py` keeps these the parts that the backend draws.
  it.each(cases)("is the one that is drawn: $case", (wanted) => {
    const [width, height] = wanted.photo;
    const view = viewOf(wanted.method, wanted.frame, wanted.rotate, {
      width,
      height,
    });
    const [across, down] = wanted.focus;

    const box = partBox(view, { across, down });

    expect(box.x).toBeCloseTo(wanted.part.x);
    expect(box.y).toBeCloseTo(wanted.part.y);
    expect(box.width).toBeCloseTo(wanted.part.width);
    expect(box.height).toBeCloseTo(wanted.part.height);
  });

  it("stays in the middle where the photo is shorter than its frame", () => {
    const view = viewOf("crop", [100, 150]);

    expect(view.room).toEqual({ x: 100, y: 0 });
    // What is stored for that side is not lost, because the user does not see it.
    const stored = { across: 10, down: 80 };
    expect(chosenPart(view, { across: 30, down: 5 }, stored)).toEqual({
      across: 30,
      down: 80,
    });
    expect(partBox(view, { across: 30, down: 80 })).toEqual({
      x: 30,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it("follows the pointer to the edges, with one decimal", () => {
    const view = viewOf("cover", [50, 50]);

    expect(draggedPart(view, MIDDLE_PART, 12.345, 40)).toEqual({
      across: 62.3,
      down: 50,
    });
    expect(draggedPart(view, MIDDLE_PART, 500, 0).across).toBe(100);
    expect(draggedPart(view, MIDDLE_PART, -500, 0).across).toBe(0);
  });

  it("goes one percent with a key, and keeps a side without a choice", () => {
    const view = viewOf("cover", [50, 50]);

    expect(steppedPart(view, { across: 99.5, down: 20 }, 1, 1)).toEqual({
      across: 100,
      down: 20,
    });
  });
});

describe("the photo for the dialog", () => {
  it("has no size while a template for it was not measured, only a reason", () => {
    const dashboard = imageWith({ xsize: 160, ysize: 120 });
    const [item] = dashboard.items;
    item.expressions = { xsize: "{{ 40 }}" };
    const itemBounds = { i: { x: 0, y: 0, width: 40, height: 120 } };
    const cut = (preview?: Parameters<typeof photoToCut>[0]["preview"]) =>
      photoToCut({ dashboard, preview, primitives: definitions }, "i");
    const before = imageWith({});

    expect(cut()).toEqual(expect.stringContaining("not known"));
    expect(cut({ composedFrom: before, itemBounds })).toEqual(
      expect.stringContaining("not known")
    );
    expect(cut({ composedFrom: dashboard, itemBounds })).toMatchObject({
      frame: { width: 40, height: 120 },
    });
  });
});

describe("the stored part of a photo", () => {
  it("is never the middle, and does not change anything when it is the same", () => {
    const dashboard = imageWith({ focus_y: 20 });

    setPhotoPart(dashboard, "i", { across: 50, down: 12.5 });
    expect(chosenIn(dashboard)).toEqual([["focus_y", 12.5]]);
    const before = JSON.stringify(dashboard);
    setPhotoPart(dashboard, "i", { across: 50, down: 12.5 });
    expect(JSON.stringify(dashboard)).toBe(before);
    setPhotoPart(dashboard, "i", MIDDLE_PART);
    expect(chosenIn(dashboard)).toEqual([]);
  });

  it("is removed with the center, also a middle from an import", () => {
    const dashboard = imageWith({ focus_x: 50, focus_y: 50 });

    setPhotoPart(dashboard, "i", MIDDLE_PART);
    expect(chosenIn(dashboard)).toHaveLength(2);
    setPhotoPart(dashboard, "i");
    expect(chosenIn(dashboard)).toEqual([]);
  });

  it("goes with another photo like its look, and stays with any other change", () => {
    const dashboard = imageWith({ url: "/local/a.png", focus_x: 20 });
    const set = (key: string, value: unknown) =>
      setPrimitiveField(dashboard, "i", key, value, definitions);

    set("resize_method", "crop");
    set("url", "/local/a.png");
    set("brightness", 40);
    expect(chosenIn(dashboard)).toEqual([
      ["focus_x", 20],
      ["brightness", 40],
    ]);
    set("brightness", null);
    expect(chosenIn(dashboard)).toEqual([["focus_x", 20]]);
    set("brightness", -40);
    set("url", "/local/b.png");
    expect(chosenIn(dashboard)).toEqual([]);
  });

  it("leaves nothing behind after a reset", () => {
    const values = { focus_x: 20, focus_y: 30, brightness: 40 };
    const dashboard = imageWith(values);
    const unset = { focus_x: null, focus_y: null, brightness: null };

    resetPrimitiveFields(dashboard, "i", unset, definitions);

    expect(chosenIn(dashboard)).toEqual([]);
  });
});
