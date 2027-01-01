import { describe, expect, it } from "vitest";
import { keepPicture } from "./dashboard-ops";
import { itemBounds } from "./item-box";
import { charactersLeft, keepFailure, keptSizeText } from "./kept-picture";
import { keepRefusal, pictureToKeep, type PictureToKeep } from "./photo-target";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions as primitives,
  primitiveItem,
} from "./test-support";
import { allItems } from "./tree";
import type {
  DlimgPrimitive,
  PreviewState,
  PrimitiveItem,
  StudioItem,
} from "./types";

const image = (
  id: string,
  look: Partial<DlimgPrimitive> = {},
  changes: Partial<PrimitiveItem> = {}
): PrimitiveItem => ({
  ...primitiveItem("dlimg", id, {
    url: "/local/garden.png",
    xsize: 300,
    ysize: 100,
    resize_method: "cover",
    ...look,
  }),
  ...changes,
});
const address = (length: number, kind = "data:image/webp;base64,") =>
  kind.padEnd(length, "A");
/** A dashboard and the picture of it, or of what it was before. */
const sceneOf = (items: StudioItem[], pictured = items) => ({
  dashboard: dashboardWith(items),
  primitives,
  preview: {
    composedFrom: dashboardWith(pictured),
    itemBounds: Object.fromEntries(
      allItems(pictured).map((item) => [item.id, itemBounds(item)])
    ),
    warnings: [],
  } as unknown as PreviewState,
});
const asked = (look?: Partial<DlimgPrimitive>, others: StudioItem[] = []) =>
  pictureToKeep(sceneOf([image("one", look), ...others]), "one");

describe("the room for pictures in a dashboard", () => {
  it("counts every picture that the backend counts", () => {
    const items = [
      image("one", { url: address(100_000) }),
      containerItem("box", [
        image("two", {
          url: ` ${address(200_000, "DATA:image/png;base64,")} `,
        }),
      ]),
      image("hidden", { url: address(30_000) }, { hidden: true }),
      image(
        "literal",
        { url: address(20_000) },
        { expressions: { url: "{{ picture }}" } }
      ),
      image("web", { url: `https://example.org/${"a".repeat(500)}` }),
    ];

    expect(charactersLeft(dashboardWith(items))).toBe(50_000);
    const full = image("three", { url: address(350_000) });
    expect(charactersLeft(dashboardWith([...items, full]))).toBe(0);
  });

  it("is told in numbers that add up to the limit", () => {
    const one = image("one", { url: ` ${address(47_999)}  ` });

    expect(keptSizeText(dashboardWith([one]), one)).toBe(
      "In the dashboard, 48 KB. 352 KB left."
    );
  });
});

describe("pictureToKeep", () => {
  it.each([
    [0, 300, { width: 300, height: 100 }],
    [90, 300, { width: 100, height: 300 }],
    // (300 + 100) / √2 is 282.8 along both sides.
    [-45, 300, { width: 283, height: 283 }],
    // No side is longer than the backend takes.
    [60, 9999, { width: 5087, height: 8192 }],
  ])("takes a turn of %i° back for the backend", (rotate, xsize, size) => {
    expect(asked({ rotate, xsize })).toMatchObject({ size, left: 400_000 });
  });

  it("waits for the picture of an automatic layout as it is now", () => {
    const row = (width: number) => [
      containerItem("row", [image("one")], { width }),
    ];

    expect(pictureToKeep(sceneOf(row(300), row(200)), "one")).toMatch(
      /size .* is not known/
    );
  });

  it.each<[string, StudioItem, RegExp]>([
    ["crop", image("one", { resize_method: "crop" }), /“Cover”/],
    ["a lock", image("one", {}, { locked: true }), /locked/],
    [
      "a template for the picture",
      image("one", { url: "" }, { expressions: { url: "{{ picture }}" } }),
      /“Image”/,
    ],
    [
      "a template for the way it fills",
      image("one", {}, { expressions: { resize_method: "{{ 'crop' }}" } }),
      /“Resize”/,
    ],
  ])("says why not with %s", (_, item, reason) => {
    expect(pictureToKeep(sceneOf([item]), "one")).toMatch(reason);
  });

  it("says when nothing is left", () => {
    const full = image("other", { url: address(400_000) });

    expect(asked({}, [full])).toContain("0 KB left");
  });

  it("has nothing to ask for one that is kept, or without a picture", () => {
    expect(asked({ url: address(100) })).toBeUndefined();
    expect(asked({ url: "  " })).toBeUndefined();
  });
});

describe("the picture that comes", () => {
  const picture = asked() as PictureToKeep;
  const refusal = (...items: StudioItem[]) =>
    keepRefusal(sceneOf(items), "one", picture, address(5000));

  it("is used when the element was only moved or adjusted", () => {
    const now = image("one", { x: 50, focus_x: 10, brightness: 20 });

    expect(refusal(now)).toBeUndefined();
  });

  it.each<[string, StudioItem[]]>([
    ["was deleted", []],
    ["has another picture", [image("one", { url: "/local/other.png" })]],
    ["has another size", [image("one", { xsize: 200 })]],
    ["has another height", [image("one", { ysize: 200 })]],
    [
      "fills its frame another way",
      [image("one", { resize_method: "contain" })],
    ],
    ["stands on its head", [image("one", { rotate: 180 })]],
  ])("is dropped when the element %s", (_, items) => {
    expect(refusal(...items)).toContain("was not kept");
  });

  it("is dropped when another one took its room", () => {
    const other = image("other", { url: address(396_000) });

    expect(refusal(image("one"), other)).toContain("4 KB left");
  });

  it("keeps the chosen part and the look, because it is the same photo", () => {
    const look = { focus_x: 10, focus_y: 90, contrast: 30 };
    const dashboard = dashboardWith([image("one", look)]);

    keepPicture(dashboard, "one", address(5000));

    expect(dashboard.items[0]).toMatchObject({
      primitive: { ...look, url: address(5000) },
    });
  });

  it("is missed with the reason", () => {
    const tooLarge = { code: "image_too_large", message: "too large" };
    const missing = {
      code: "image_failed",
      message: "the file does not exist",
    };

    expect(keepFailure(tooLarge, 12_900)).toContain("12 KB left");
    expect(keepFailure(missing, 12_900)).toContain("the file does not exist");
  });
});
