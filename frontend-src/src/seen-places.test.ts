import { describe, expect, it } from "vitest";
import { seenPlaces } from "./seen-places";
import {
  marqueeSelection,
  selectionBox,
  snapTargetsFor,
} from "./selection-gesture";
import {
  containerItem,
  dashboardWith,
  primitiveItem,
  rectangleItem,
  widgetItem,
} from "./test-support";
import { containerAt } from "./tree";
import type { ItemBounds, StudioItem } from "./types";

const box = (
  x: number,
  y: number,
  width: number,
  height: number
): ItemBounds => ({ x, y, width, height });

const nothingMeasured = () => undefined;

const rectangle = (
  id: string,
  { x, y, width, height }: ItemBounds,
  values: Record<string, unknown> = {}
): StudioItem =>
  primitiveItem("rectangle", id, {
    x_start: x,
    y_start: y,
    x_end: x + width - 1,
    y_end: y + height - 1,
    ...values,
  });

const inklet = (frame: ItemBounds, rotation: number): StudioItem => ({
  ...widgetItem("inklet"),
  frame,
  rotation,
});

/** It turns about (200, 200), so all in it is seen between (150, 100) and (250, 300). */
const turnedBox = (children: StudioItem[], rotation = 90): StudioItem => ({
  ...containerItem("box", children, box(100, 150, 200, 100)),
  rotation,
});

const INSIDE = box(10, 10, 40, 20);
/** The same on the display, before the container is turned. */
const UPRIGHT = box(110, 160, 40, 20);

describe("what is seen of something turned", () => {
  it.each([
    ["an element", rectangle("in", INSIDE), 90, box(220, 110, 20, 40), 90],
    ["an Inklet at 90", inklet(INSIDE, 90), 90, box(210, 120, 40, 20), 180],
    // These are upright, but at another place.
    ["an Inklet at 270", inklet(INSIDE, 270), 90, box(210, 120, 40, 20), 0],
    ["one at 90 in 270", inklet(INSIDE, 90), 270, box(150, 260, 40, 20), 0],
  ])("is where %s is selected", (_what, item, rotation, seen, degrees) => {
    const dashboard = dashboardWith([turnedBox([item], rotation)]);
    const touchedBy = (marquee: ItemBounds): string[] =>
      marqueeSelection(dashboard, marquee, "box", nothingMeasured);

    const { frameOf } = seenPlaces(dashboard.items);
    expect(frameOf(item, UPRIGHT).degrees).toBe(degrees);
    expect(selectionBox(dashboard, [item.id], nothingMeasured)).toEqual(seen);
    expect(touchedBy({ ...seen, width: 1, height: 1 })).toEqual([item.id]);
    expect(touchedBy(UPRIGHT)).toEqual([]);
  });

  it("gives the lines that its neighbors snap to", () => {
    const beside = rectangle("beside", box(0, 0, 10, 10));
    const outside = dashboardWith([turnedBox([]), beside]);
    const inside = dashboardWith([
      turnedBox([rectangle("in", INSIDE), rectangle("other", INSIDE)]),
    ]);

    expect(
      snapTargetsFor(outside, ["beside"], "beside", nothingMeasured)?.siblings
    ).toEqual([box(150, 100, 100, 200)]);
    expect(
      snapTargetsFor(inside, ["other"], "other", nothingMeasured)
    ).toMatchObject({
      siblings: [box(220, 110, 20, 40)],
      parent: box(150, 100, 100, 200),
    });
  });

  it("has the lines of a neighbor that only the picture has placed", () => {
    const placed = rectangle("placed", INSIDE);
    const dashboard = dashboardWith([
      turnedBox([placed, rectangle("other", INSIDE)]),
    ]);
    const absolute = { ...UPRIGHT, x: 150, absolute: true };
    const measure = ({ id }: StudioItem) =>
      id === "placed" ? absolute : undefined;

    expect(
      snapTargetsFor(dashboard, ["other"], "other", measure)?.siblings
    ).toEqual([box(220, 150, 20, 40)]);
  });

  it("is the whole display for a debug grid, whatever is turned around it", () => {
    const grid = primitiveItem("debug_grid", "grid");
    const dashboard = dashboardWith([turnedBox([grid])]);
    const display = box(0, 0, 400, 300);

    expect(selectionBox(dashboard, ["grid"], () => display)).toEqual(display);
    const { frameOf } = seenPlaces(dashboard.items);
    expect(frameOf(grid, display)).toMatchObject({ box: display, degrees: 0 });
  });

  it("is where a container takes what is let go", () => {
    const inner = containerItem("inner", [], INSIDE);
    const items = [turnedBox([inner])];
    const { boxOf } = seenPlaces(items);
    const at = (x: number, y: number): string | undefined =>
      containerAt(items, x, y, [], undefined, nothingMeasured, 0, boxOf)?.id;

    expect(at(230, 130)).toBe("inner");
    expect(at(160, 290)).toBe("box");
    // Both are here only upright.
    expect(at(115, 165)).toBeUndefined();
  });
});

describe("the angle of an element", () => {
  const FRAME = box(10, 10, 41, 20);
  const templated = { rotation: "{{ 0 }}" };

  it("comes from the picture where a template sets it", () => {
    const turned = {
      ...primitiveItem("dlimg", "image"),
      expressions: templated,
    };
    const upright = {
      ...rectangle("shape", FRAME, { rotation: 90 }),
      expressions: templated,
    };
    const typed = rectangle("typed", FRAME, { rotation: 90 });
    const { frameOf, boxOf } = seenPlaces([turned, upright, typed], {
      itemBounds: { image: FRAME, shape: FRAME, typed: FRAME },
      // The stored angle is newer than the picture unless a template sets it.
      itemRotations: { image: 90, shape: 0, typed: 0 },
    });

    expect(frameOf(turned, FRAME).degrees).toBe(90);
    // Its middle is between two pixels, so whole ones around it are taken.
    expect(boxOf(turned, FRAME)).toEqual(box(20, -1, 21, 42));
    expect(frameOf(upright, FRAME).degrees).toBe(0);
    expect(boxOf(upright, FRAME)).toEqual(FRAME);
    expect(frameOf(typed, FRAME).degrees).toBe(90);
  });

  it("other than a quarter turn only counts for its frame", () => {
    const tilted = rectangle("tilted", FRAME, { rotation: 37 });
    const free = seenPlaces([tilted]);
    const inside = seenPlaces([turnedBox([tilted])]);

    expect(free.frameOf(tilted, FRAME).degrees).toBe(37);
    expect(free.boxOf(tilted, FRAME)).toEqual(FRAME);
    expect(inside.frameOf(tilted, FRAME).degrees).toBe(127);
    expect(inside.boxOf(tilted, INSIDE)).toEqual(box(370, 10, 20, 40));
    const dashboard = dashboardWith([tilted, rectangleItem("other")]);
    expect(
      snapTargetsFor(dashboard, ["other"], "other", nothingMeasured)?.siblings
    ).toEqual([FRAME]);
  });
});
