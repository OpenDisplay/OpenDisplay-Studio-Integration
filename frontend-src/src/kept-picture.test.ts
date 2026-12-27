import { describe, expect, it } from "vitest";
import { keepPicture } from "./dashboard-ops";
import { charactersLeft, keepFailure, keptSizeText } from "./kept-picture";
import type { PicturedDashboard } from "./measured-box";
import { keepRefusal, pictureToKeep } from "./photo-target";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions as primitives,
  primitiveItem,
} from "./test-support";
import type { DlimgPrimitive, PrimitiveItem, StudioItem } from "./types";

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
const sceneOf = (...items: StudioItem[]): PicturedDashboard => ({
  dashboard: dashboardWith(items),
  primitives,
});
const asked = (look?: Partial<DlimgPrimitive>, others: StudioItem[] = []) =>
  pictureToKeep(sceneOf(image("one", look), ...others), "one");
const question = { url: "/local/garden.png", left: 400_000 };

describe("the room for pictures in a dashboard", () => {
  it("counts every picture that the backend counts", () => {
    const items = [
      image("one", { url: address(100_000) }),
      containerItem("box", [
        image("two", {
          url: ` ${address(200_000, "DATA:image/png;base64,")} `,
        }),
      ]),
      image("web", { url: `https://example.org/${"a".repeat(500)}` }),
    ];

    expect(charactersLeft(dashboardWith(items))).toBe(100_000);
    const full = image("three", { url: address(350_000) });
    expect(charactersLeft(dashboardWith([...items, full]))).toBe(0);
  });

  it("is told in numbers that add up to the limit", () => {
    expect(keptSizeText(address(47_500), 352_500)).toBe(
      "In the dashboard, 48 KB. 352 KB left."
    );
  });
});

describe("pictureToKeep", () => {
  it("asks for the size that the picture is shown at", () => {
    expect(asked()).toEqual({ ...question, width: 300, height: 100 });
  });

  it("takes the turn back, because the backend gets no angle", () => {
    const turned = (rotate: number) => ({ rotate, xsize: 300, ysize: 100 });

    expect(asked(turned(90))).toEqual({ ...question, width: 100, height: 300 });
    // (300 + 100) / √2 is 282.8 along both sides.
    expect(asked(turned(-45))).toEqual({
      ...question,
      width: 283,
      height: 283,
    });
    const largest = { rotate: 45, xsize: 8192, ysize: 8192 };
    expect(asked(largest)).toMatchObject({ width: 8192, height: 8192 });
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
    [
      "a template for a size that nobody measured",
      image("one", {}, { expressions: { xsize: "{{ 90 }}" } }),
      /size .* is not known/,
    ],
  ])("says why not with %s", (_, item, reason) => {
    expect(pictureToKeep(sceneOf(item), "one")).toMatch(reason);
  });

  it("says when nothing is left", () => {
    const full = image("other", { url: address(400_000) });

    expect(asked({}, [full])).toContain("0 KB left");
  });

  it("has nothing to ask for one that is kept, or without a picture", () => {
    expect(asked({ url: address(100) })).toBeUndefined();
    expect(asked({ url: "" })).toBeUndefined();
  });
});

describe("the picture that comes", () => {
  const picture = { ...question, width: 300, height: 100 };
  const refusal = (...items: StudioItem[]) =>
    keepRefusal(sceneOf(...items), "one", picture, address(5000));

  it("is used when the element was only moved or adjusted", () => {
    const now = image("one", { x: 50, focus_x: 10, brightness: 20 });

    expect(refusal(now)).toBeUndefined();
  });

  it.each<[string, StudioItem[]]>([
    ["was deleted", []],
    ["has another picture", [image("one", { url: "/local/other.png" })]],
    ["has another size", [image("one", { xsize: 200 })]],
    ["has another height", [image("one", { ysize: 200 })]],
    ["is cropped now", [image("one", { resize_method: "crop" })]],
  ])("is dropped when the element %s", (_, items) => {
    expect(refusal(...items)).toContain("changed meanwhile");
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
