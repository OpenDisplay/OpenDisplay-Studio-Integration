import { describe, expect, it } from "vitest";
import { PhotoSpot } from "./photo-target";
import {
  containerItem,
  dashboardWith,
  textItem,
  widgetItem,
} from "./test-support";
import type { ContainerItem, StudioItem } from "./types";

const ROW = { layoutRules: { display: "flex" } } as const;

describe("PhotoSpot", () => {
  const items = (row: Partial<ContainerItem> = ROW): StudioItem[] => [
    containerItem("panel", [], { x: 10, y: 20 }),
    containerItem("row", [textItem("a"), textItem("b")], row),
  ];
  const movedIn = (target: object, now: StudioItem[]) =>
    new PhotoSpot(dashboardWith(items()), textItem("new"), target, {}).movedIn(
      dashboardWith(now),
      {}
    );
  const [panel, row] = items();
  const inPanel = { parentId: "panel" };
  const beforeB = { parentId: "row", beforeId: "b" };

  it("goes with its container", () => {
    const moved = containerItem("panel", [], { x: 15, y: 50 });

    expect(movedIn(inPanel, [moved, row])).toEqual({ x: 5, y: 30 });
  });

  it("goes with a container that is turned, or in a turned one", () => {
    const now = (box: Partial<ContainerItem>, x = 10) =>
      dashboardWith([
        containerItem("box", [containerItem("panel", [], { x })], {
          ...{ x: 100, y: 50, width: 200, height: 200, rotation: 90 },
          ...box,
        }),
      ]);
    // Its middle is at (250, 100).
    const photo = {
      ...widgetItem("new"),
      frame: { x: 220, y: 80, width: 60, height: 40 },
    };
    const spot = new PhotoSpot(now({}), photo, inPanel, {});

    // To the right in the turned box is down on the display.
    expect(spot.movedIn(now({}, 15), {})).toEqual({ x: 0, y: 5 });
    expect(spot.movedIn(now({ x: 120 }), {})).toEqual({ x: 20, y: 0 });
    // The box turns about (200, 150), and takes the place along to (250, 200) and (150, 100).
    expect(spot.movedIn(now({ rotation: 180 }), {})).toEqual({ x: 0, y: 100 });
    expect(spot.movedIn(now({ rotation: undefined }), {})).toEqual({
      x: -100,
      y: 0,
    });
  });

  it.each<[string, object, StudioItem[]]>([
    ["its container was deleted", inPanel, [row]],
    ["its neighbour was deleted", beforeB, [containerItem("row", [], ROW)]],
    [
      "its neighbour left the layout",
      beforeB,
      [containerItem("row", [textItem("a")], ROW), textItem("b")],
    ],
    ["the layout was removed", beforeB, items({ layoutRules: {} })],
    [
      "the dashboard is full",
      {},
      Array.from({ length: 256 }, (_, index) => textItem(`text-${index}`)),
    ],
  ])("is gone when %s", (_, target, now) => {
    expect(movedIn(target, now)).toBeUndefined();
  });

  it("is still there when something else was changed", () => {
    expect(movedIn(beforeB, [row])).toEqual({ x: 0, y: 0 });
    expect(movedIn({}, [panel])).toEqual({ x: 0, y: 0 });
  });
});
