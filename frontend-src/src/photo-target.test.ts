import { describe, expect, it } from "vitest";
import { PhotoSpot } from "./photo-target";
import { containerItem, dashboardWith, textItem } from "./test-support";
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

    const inTurned = (x: number) =>
      dashboardWith([
        containerItem("box", [containerItem("panel", [], { x })], {
          rotation: 90,
        }),
      ]);
    const spot = new PhotoSpot(inTurned(10), textItem("new"), inPanel, {});
    // To the right in the upright box is down on the display.
    expect(spot.movedIn(inTurned(15), {})).toEqual({ x: 0, y: 5 });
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
