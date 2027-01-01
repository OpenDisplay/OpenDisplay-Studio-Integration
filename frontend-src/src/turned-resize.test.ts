import { describe, expect, it } from "vitest";
import { itemBounds, resizeConstraints } from "./geometry";
import { sizeLimit } from "./primitives";
import { hasTurnedSquares } from "./locks";
import type { ResizeHandle } from "./resize";
import { centerOf, withRotation } from "./rotation";
import { ownFrame, ownSeenBox, type PicturedTurns } from "./seen-places";
import { resizeAsSeen } from "./selection-gesture";
import type { SnapTargets } from "./snapping";
import {
  circleItem,
  containerItem,
  dashboardWith,
  primitiveDefinitions,
  primitiveItem,
  rectangleItem,
  textItem,
  widgetItem,
} from "./test-support";
import { boundsOf } from "./turned-space";
import type { ItemBounds, StudioItem } from "./types";

const dashboard = dashboardWith([]);
/** The backend reports the middle of a rectangle or a circle, the only primitives here. */
const picture = (item: StudioItem): PicturedTurns => {
  if (item.id === "label") return picturedLetters(item);
  const box = itemBounds(item);
  return {
    itemBounds: { [item.id]: box },
    itemPivots: { [item.id]: centerOf(box) },
  };
};
/** A text with a box of odd sides, whose letters are not in its middle. */
const boxedText = (degrees: number): StudioItem =>
  withRotation(
    primitiveItem("text", "label", {
      ...{ x: 170, y: 90, anchor: "mm" },
      ...{ max_width: 101, fit_height: 64 },
    }),
    degrees
  );
/** The backend reports the middle of the letters. */
const picturedLetters = (item: StudioItem): PicturedTurns => ({
  ...{ itemBounds: { [item.id]: itemBounds(item) } },
  itemPivots: { [item.id]: { x: 140, y: 80 } },
});
const seen = (item: StudioItem): ItemBounds =>
  ownSeenBox(item, itemBounds(item), picture(item));

const pulled = (
  item: StudioItem,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  { shift = false, targets }: { shift?: boolean; targets?: SnapTargets } = {}
) =>
  resizeAsSeen(
    item,
    handle,
    shift,
    { dx, dy },
    dashboard,
    {
      snapEnabled: targets !== undefined,
      definitions: primitiveDefinitions,
      picture: picture(item),
    },
    targets
  );

/** An Inklet of an odd size, whose middle is between two pixels. */
const oddInklet = (degrees: number, size = {}): StudioItem => ({
  ...withRotation(widgetItem(), degrees),
  frame: { x: 201, y: 150, width: 101, height: 64, ...size },
});
const right = ({ x, width }: ItemBounds): number => x + width;
const bottom = ({ y, height }: ItemBounds): number => y + height;

describe("resizing something at a quarter turn", () => {
  // The square of the upright element that is seen on the right, or at the bottom right.
  it.each([
    [90, "n", "ne"],
    [180, "w", "nw"],
    [270, "s", "sw"],
  ] as const)(
    "moves only the sides that are pulled at %d degrees",
    (degrees, side, corner) => {
      const box = rectangleItem("box", { x_end: 120, y_start: 21 });
      for (const item of [
        oddInklet(degrees),
        withRotation(containerItem("box"), degrees),
        withRotation(box, degrees),
        boxedText(degrees),
      ]) {
        const before = seen(item);

        for (const by of [-11, 18]) {
          const wider = seen(pulled(item, side, by, 5).item);
          expect(wider).toEqual({ ...before, width: before.width + by });

          expect(seen(pulled(item, corner, by, 5).item)).toEqual({
            ...before,
            width: before.width + by,
            height: before.height + 5,
          });
        }
      }
    }
  );

  it("keeps the side across at the smallest size and where storing ends", () => {
    const { minimumWidth, minimumHeight } = resizeConstraints(widgetItem());
    for (const degrees of [90, 180, 270]) {
      const item = oddInklet(degrees);
      const before = seen(item);
      const [handle] = { 90: ["n"], 180: ["w"], 270: ["s"] }[degrees] ?? [];

      const small = pulled(item, handle as ResizeHandle, -900, 0).item;
      const large = pulled(item, handle as ResizeHandle, 9000, 0).item;
      const { width, height } = dashboard.display;

      const least = degrees === 180 ? minimumWidth : minimumHeight;
      expect(seen(small)).toEqual({ ...before, width: least });
      const most = sizeLimit(degrees === 180 ? width : height);
      expect(seen(large)).toEqual({ ...before, width: most });
    }
  });

  it("goes on where the upright element is far beyond the display", () => {
    const wide = dashboardWith([], { width: 800, height: 300 });
    const wideness = (y: number, by: number, shift = false): number => {
      const frame = { x: 0, y, width: 100, height: 60 };
      const item = { ...withRotation(widgetItem(), 90), frame };
      const options = { snapEnabled: false };
      const delta = { dx: by, dy: 0 };
      const { item: wider } = resizeAsSeen(
        item,
        "n",
        shift,
        delta,
        wide,
        options
      );
      const box = ownSeenBox(wider, itemBounds(wider));
      expect(box.x).toBe(20);
      return box.width;
    };

    expect(wideness(0, 400)).toBe(460);
    expect(wideness(0, 400, true)).toBe(460);
    // It can be twice as high as the display.
    expect(wideness(0, 9000)).toBe(600);
    // Its middle stays at -170, and its upper edge can be at -300: 130 pixels and a half one.
    expect(wideness(-200, 9000)).toBe(261);
  });

  it("goes by the frame that is drawn where the backend reports no middle", () => {
    const image = primitiveItem("dlimg", "image", { xsize: 80, ysize: 40 });
    for (const degrees of [90, 270]) {
      const item = withRotation(image, degrees);
      const frame = (of: StudioItem): ItemBounds =>
        boundsOf(ownFrame(of, itemBounds(of)));
      const start = frame(item);
      const handle = degrees === 90 ? "n" : "s";
      const pull = (by: number, line: number) =>
        resizeAsSeen(
          item,
          handle,
          false,
          { dx: by, dy: 0 },
          dashboard,
          { snapEnabled: true, definitions: primitiveDefinitions },
          {
            siblings: [{ x: line, y: 400, width: 50, height: 20 }],
            parent: { x: -900, y: -900, width: 1, height: 1 },
          }
        );

      for (const by of [40, 43]) {
        const { item: wider, guides } = pull(by, right(start) + by);
        const now = frame(wider);
        expect(Math.abs(now.x - start.x)).toBeLessThanOrEqual(0.5);
        // A line is shown only where the drawn frame has its edge.
        const isThere = right(now) === right(start) + by;
        expect(guides.some(({ axis }) => axis === "x")).toBe(isThere);
        expect(isThere).toBe(by === 40);
      }
    }
  });

  it("snaps to what is seen beside it, and shows the line there", () => {
    const item = oddInklet(90);
    const edge = right(seen(item));
    const parent = { x: 0, y: 0, width: 800, height: 480 };
    const sibling = { x: edge + 23, y: 300, width: 70, height: 40 };

    const { item: wider, guides } = pulled(item, "n", 20, 0, {
      targets: { parent, siblings: [sibling] },
    });

    expect(right(seen(wider))).toBe(sibling.x);
    expect(guides).toContainEqual(
      expect.objectContaining({ axis: "x", position: sibling.x })
    );
  });

  it("snaps to the grid and to the columns as they are on the display", () => {
    const parent = { x: 0, y: 0, width: 800, height: 480 };
    const far = { siblings: [], parent };
    const { padding, snapSize } = dashboard.display;
    const none = { starts: [], ends: [] };
    for (const [degrees, handle] of [
      [90, "ne"],
      [180, "nw"],
      [270, "sw"],
    ] as const) {
      const item = oddInklet(degrees);
      const edge = right(seen(item));

      const onGrid = seen(pulled(item, handle, 47, 33, { targets: far }).item);
      expect((right(onGrid) - padding) % snapSize).toBe(0);
      expect((bottom(onGrid) - padding) % snapSize).toBe(0);

      const columns = {
        x: { starts: [edge + 36], ends: [edge + 44] },
        y: none,
      };
      const targets = { ...far, columns };
      const onColumn = seen(pulled(item, handle, 38, 0, { targets }).item);
      expect(right(onColumn)).toBe(edge + 44);
    }
  });

  it("scales what is in a group, along the side that is pulled", () => {
    const child = { ...widgetItem("child") };
    child.frame = { x: 20, y: 30, width: 60, height: 60 };
    const group = containerItem("group", [child], { grouped: true });

    // It is 120 high, which is seen as its width.
    const { item } = pulled(withRotation(group, 90), "n", 120, 0);

    expect(item).toMatchObject({
      width: 200,
      height: 240,
      children: [{ frame: { x: 20, y: 60, width: 60, height: 120 } }],
    });
  });

  it("keeps the shape with Shift, and a circle round", () => {
    const item = withRotation(containerItem("box"), 90);
    const before = seen(item);

    const larger = seen(pulled(item, "ne", 60, 0, { shift: true }).item);
    expect(larger).toEqual({ ...before, width: 180, height: 300 });

    const circle = withRotation(circleItem(), 90);
    const { x, y, width } = seen(circle);
    const round = seen(pulled(circle, "ne", 20, 20).item);
    expect(round).toEqual({ x, y, width: width + 20, height: width + 20 });
  });

  it("has squares only where everything can be worked out", () => {
    const has = (item: StudioItem, degrees = 90): boolean =>
      hasTurnedSquares(item, degrees, primitiveDefinitions);
    const driven = { ...rectangleItem(), expressions: { x_end: "{{ 9 }}" } };

    expect(has(widgetItem())).toBe(true);
    expect(has(rectangleItem())).toBe(true);
    expect(has(rectangleItem(), 45)).toBe(false);
    expect(has(driven)).toBe(false);
    expect(has(textItem())).toBe(false);
    expect(has(boxedText(90))).toBe(true);
    expect(has(primitiveItem("multiline", "lines"))).toBe(false);
  });
});
