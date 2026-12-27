import { describe, expect, it } from "vitest";
import { alignInParent } from "./align";
import { applyMoves, planAlign, planDistribute } from "./align-selection";
import { workingArea } from "./geometry";
import { nudgeItems } from "./nudge";
import type { ResizeHandle } from "./resize";
import { seenPlaces, turnAround } from "./seen-places";
import {
  movedGuides,
  moveSelection,
  moveTargets,
  resizeAsSeen,
  seenBox,
  snapTargetsFor,
} from "./selection-gesture";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions as definitions,
  widgetItem,
} from "./test-support";
import { findItem, locate, replaceItem, withOffsets } from "./tree";
import type { Dashboard, ItemBounds, StudioItem } from "./types";

type Box = [x: number, y: number, width: number, height: number];
interface Case {
  board: () => Dashboard;
  /** Where `a` is seen, worked out by hand. */
  start: Box;
  /** The square of `a` that is seen on the right. */
  right: ResizeHandle;
  /** The container of `a`. */
  around: string;
}

const boxOf = ([x, y, width, height]: Box): ItemBounds => ({
  x,
  y,
  width,
  height,
});
const inklet = (id: string, box: Box, rotation?: 90): StudioItem => ({
  ...widgetItem(id),
  frame: boxOf(box),
  rotation,
});
/** It covers 100 to 300 by 50 to 250 and turns about (200, 150). */
const inQuarter = (children: StudioItem[]): Dashboard =>
  dashboardWith([
    containerItem("box", children, {
      y: 50,
      height: 200,
      rotation: 90,
      grouped: true,
    }),
  ]);
/** The inner one turns back, so what is in it is upright, but 70 to the right and 10 up. */
const inBoth = (children: StudioItem[]): Dashboard =>
  inQuarter([
    containerItem("inner", children, {
      x: 10,
      y: 20,
      width: 100,
      height: 100,
      rotation: 270,
    }),
  ]);

const CASES: [string, Case][] = [
  [
    "at 90",
    {
      board: () =>
        inQuarter([
          inklet("a", [20, 30, 60, 40]),
          inklet("b", [100, 110, 20, 30]),
        ]),
      start: [230, 70, 40, 60],
      right: "n",
      around: "box",
    },
  ],
  [
    "at 270 in 90",
    {
      board: () =>
        inBoth([inklet("a", [10, 30, 60, 40]), inklet("b", [60, 75, 20, 10])]),
      start: [190, 90, 60, 40],
      right: "e",
      around: "inner",
    },
  ],
  [
    "at 90 and turned itself",
    {
      board: () =>
        inQuarter([
          inklet("a", [20, 30, 60, 40], 90),
          inklet("b", [100, 110, 20, 30]),
        ]),
      start: [220, 80, 60, 40],
      right: "w",
      around: "box",
    },
  ],
];

const measure = () => undefined;
const movable = () => true;
const seen = (dashboard: Dashboard, id: string): Box => {
  const placed = withOffsets(dashboard.items).find(
    ({ item }) => item.id === id
  );
  const box = placed && seenBox(placed, measure, seenPlaces(dashboard.items));
  if (!box) throw new Error(`Nobody sees ${id}`);
  return [box.x, box.y, box.width, box.height];
};
const after = (dashboard: Dashboard, items: StudioItem[]): Dashboard => {
  const next = structuredClone(dashboard);
  for (const item of items) replaceItem(next, item);
  return next;
};

describe.each(CASES)("something in a container %s", (_where, one) => {
  const { board, start, right, around } = one;
  const [x, y, width, height] = start;

  it("follows the pointer with all that is dragged, and snaps as it is seen", () => {
    const dashboard = board();
    expect(seen(dashboard, "a")).toEqual(start);
    const dragged = (ids: string[], dx: number, dy: number, snaps = true) => {
      const targets = moveTargets(dashboard, ids, measure, definitions);
      const lines = snapTargetsFor(dashboard, ids, "a", measure);
      const items = moveSelection(
        targets,
        "a",
        dx,
        dy,
        dashboard,
        snaps,
        lines
      );
      const guides = lines ? movedGuides(targets, items, lines) : [];
      return { moved: after(dashboard, items), guides };
    };

    const { moved } = dragged(["a", "b"], 17, 9, false);
    expect(seen(moved, "a")).toEqual([x + 17, y + 9, width, height]);
    const [bX, bY, ...size] = seen(dashboard, "b");
    expect(seen(moved, "b")).toEqual([bX + 17, bY + 9, ...size]);

    // Two pixels beside the left edge of the other one.
    const beside = dragged(["a"], bX - x + 2, 0);
    expect(seen(beside.moved, "a")[0]).toBe(bX);
    expect(beside.guides).toContainEqual(
      expect.objectContaining({ axis: "x", position: bX })
    );
  });

  it("gets wider on the side that is pulled, and snaps there", () => {
    const dashboard = board();
    const item = findItem(dashboard.items, "a");
    if (!item) throw new Error("There is no such element");
    const pulled = (dx: number, dy: number, snapEnabled = false): Box => {
      const { item: wider } = resizeAsSeen(
        item,
        right,
        false,
        { dx, dy },
        dashboard,
        {
          snapEnabled,
          definitions,
          offset: locate(dashboard.items, "a")?.offset,
          around: turnAround(dashboard.items, "a"),
          minSize: { width: 8, height: 8 },
        },
        { siblings: [], parent: { x: -900, y: -900, width: 1, height: 1 } }
      );
      return seen(after(dashboard, [wider]), "a");
    };

    expect(pulled(11, 5)).toEqual([x, y, width + 11, height]);
    const { snapSize, padding } = dashboard.display;
    const [, , snapped] = pulled(12, 0, true);
    expect((x + snapped - padding) % snapSize).toBe(0);
  });

  it("goes with an arrow key as it is seen, until it has left the display", () => {
    const nudged = (dx: number, dy: number): Box => {
      const next = board();
      const area = workingArea(next);
      nudgeItems(next, ["a"], dx, dy, area, movable, definitions);
      return seen(next, "a");
    };

    expect(nudged(1, 0)).toEqual([x + 1, y, width, height]);
    expect(nudged(0, -1)).toEqual([x, y - 1, width, height]);
    expect(nudged(999, 0)).toEqual([400, y, width, height]);
  });

  it("is aligned and spread as it is seen", () => {
    const options = { target: "parent", measure, movable } as const;
    const ids = ["a", "b"];
    const [left, top, across, down] = seen(board(), around);
    const [, otherY] = seen(board(), "b");

    const aligned = board();
    applyMoves(aligned, planAlign(aligned, ids, "left", options), definitions);
    expect(seen(aligned, "a")).toEqual([left, y, width, height]);
    expect(seen(aligned, "b").slice(0, 2)).toEqual([left, otherY]);

    const spread = board();
    const moves = planDistribute(spread, ids, "horizontal", options);
    applyMoves(spread, moves, definitions);
    const places = ids.map((id) => seen(spread, id));
    expect(Math.min(...places.map(([at]) => at))).toBe(left);
    expect(Math.max(...places.map(([at, , wide]) => at + wide))).toBe(
      left + across
    );
    expect(places.map(([, at]) => at)).toEqual([y, otherY]);

    const corner = board();
    alignInParent(corner, "a", "rb", definitions);
    expect(seen(corner, "a")).toEqual([
      left + across - width,
      top + down - height,
      width,
      height,
    ]);
  });
});
