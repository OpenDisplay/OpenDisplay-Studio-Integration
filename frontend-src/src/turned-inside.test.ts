import { describe, expect, it } from "vitest";
import { alignInParent } from "./align";
import { applyMoves, planAlign, planDistribute } from "./align-selection";
import {
  turnedWith,
  copyRefusal,
  dissolveGroup,
  moveInTree,
  moveRefusal,
  pasteRefusal,
  settleDrop,
  ungroupRefusal,
  type TreeMove,
} from "./automatic-children";
import {
  copyItems,
  duplicateItems,
  pasteIntoLayout,
  pasteItems,
  withPlaces,
  type ClipboardData,
} from "./clipboard";
import { centerInTurned, insertOnDisplay } from "./container-ops";
import { dropPlaceAt, movedBy, moveOutOfLayout } from "./drop-place";
import { itemBounds, workingArea } from "./geometry";
import { resizedInLayout } from "./layout-resize";
import { nudgeItems, stepInOrder } from "./nudge";
import type { ResizeHandle } from "./resize";
import { ownRotation, type Position } from "./rotation";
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
  primitiveItem,
  textItem,
  widgetItem,
} from "./test-support";
import { findItem, locate, replaceItem, withOffsets } from "./tree";
import type { Direction } from "./region-splits";
import type { Dashboard, ItemBounds, PreviewState, StudioItem } from "./types";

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

describe("something in a turned layout", () => {
  const flex = { layoutRules: { display: "flex" } };
  /** It covers 100 to 300 by 50 to 170, and its beginning is seen at the top. */
  const quarter = dashboardWith([
    containerItem(
      "row",
      [widgetItem("a"), containerItem("panel", [widgetItem("deep")])],
      { ...flex, rotation: 90 }
    ),
  ]);
  /** It covers 110 to 210 by 70 to 170, and is seen upright 70 to the right and 10 up. */
  const both = inQuarter([
    containerItem("row", [widgetItem("a"), widgetItem("b")], {
      ...flex,
      x: 10,
      y: 20,
      width: 100,
      height: 100,
      rotation: 270,
    }),
  ]);
  const PLACES: Record<string, ItemBounds> = {
    row: boxOf([100, 50, 200, 120]),
    a: boxOf([100, 50, 50, 120]),
    panel: boxOf([150, 50, 80, 120]),
    deep: boxOf([150, 50, 20, 20]),
  };
  const OTHERS: Record<string, ItemBounds> = {
    row: boxOf([110, 70, 100, 100]),
    a: boxOf([110, 70, 40, 100]),
    b: boxOf([150, 70, 40, 100]),
  };
  const dropped = (
    dashboard: Dashboard,
    frames: Record<string, ItemBounds>,
    x: number,
    y: number,
    id = "a",
    item = findItem(dashboard.items, id)
  ) => {
    const preview = {
      composedFrom: dashboard,
      itemBounds: frames,
    } as PreviewState;
    const scene = {
      dashboard,
      preview,
      definitions,
      edge: 8,
      measure: (item: StudioItem, arranged = false) =>
        arranged ? frames[item.id] : undefined,
    };
    if (!item) throw new Error("There is no such element");
    return dropPlaceAt(scene, item, { x, y });
  };

  it("goes to the place that is pointed at, with its line there", () => {
    expect(dropped(quarter, PLACES, 200, 170)).toMatchObject({
      kind: "layout",
      slot: {
        beside: { id: "panel", edge: "after" },
        marker: { x: 140, y: 140, length: 120, isVertical: false },
      },
    });
    expect(dropped(both, OTHERS, 275, 100)).toMatchObject({
      kind: "layout",
      slot: {
        beside: { id: "b", edge: "after" },
        marker: { x: 260, y: 60, length: 100, isVertical: true },
      },
    });
    // The panel is seen from 60 to 140. The first 8 pixels count as beside it.
    expect(dropped(quarter, PLACES, 200, 64).kind).toBe("nothing");
    expect(dropped(quarter, PLACES, 200, 100)).toEqual({
      kind: "absolute",
      containerId: "panel",
    });
    // A new one is upright in the row, as its neighbours are.
    const added = inklet("new", [0, 0, 60, 40]);
    expect(dropped(quarter, PLACES, 200, 170, "new", added)).toMatchObject({
      kind: "layout",
      slot: { beside: { id: "panel", edge: "after" } },
    });
    // An element from outside goes by the turns of the row, and not by its own surroundings.
    const more = structuredClone(quarter);
    more.items.push(inklet("free", [500, 0, 60, 40], 90));
    expect(dropped(more, PLACES, 200, 170, "free")).toMatchObject({
      kind: "layout",
      containerId: "row",
      slot: { marker: { x: 140, y: 140, length: 120, isVertical: false } },
    });
  });

  it("is let go in and out of an absolute container by what the pointer moved", () => {
    const placeOf = (dashboard: Dashboard): ItemBounds => {
      const { item, parent } = locate(dashboard.items, "deep") ?? {};
      if (!item) throw new Error("It is gone");
      const box = itemBounds(item);
      const { x, y } = parent ? PLACES.panel : { x: 0, y: 0 };
      const upright = { ...box, x: box.x + x, y: box.y + y };
      const places = seenPlaces(dashboard.items, { itemBounds: PLACES });
      return places.boxOf(item, upright);
    };
    const { x, y, width, height } = placeOf(quarter);
    for (const goal of ["panel", undefined]) {
      const dashboard = structuredClone(quarter);
      const by = { x: 7, y: 30 };
      const move = moveOutOfLayout(quarter.items, "deep", goal, by);
      moveInTree(dashboard, move, definitions, { bounds: PLACES, freed: [] });

      expect(locate(dashboard.items, "deep")?.parent?.id).toBe(goal);
      const moved = { x: x + 7, y: y + 30, width, height };
      expect(placeOf(dashboard)).toEqual(moved);
    }
  });

  it("is resized by the handle at the side that is seen", () => {
    const start = {
      item: widgetItem("a"),
      frame: PLACES.a,
      minimum: { width: 8, height: 8 },
      context: { whole: {}, limits: { width: 800, height: 600 } },
      around: turnAround(quarter.items, "a"),
    };
    const sizeAfter = (handle: "e" | "s", dx: number, dy: number) =>
      resizedInLayout(start, handle, dx, dy).size;

    expect(sizeAfter("e", 99, 15)).toEqual({ key: "w", value: 65 });
    expect(sizeAfter("s", -15, 99)).toEqual({ key: "h", value: 135 });
  });

  it("changes its order with the arrows that are seen", () => {
    const stepOf = (dashboard: Dashboard, direction: Direction) =>
      stepInOrder(dashboard.items, "a", direction);

    expect(stepOf(quarter, "down")).toBe("down");
    expect(stepOf(quarter, "up")).toBe("up");
    // Upright, the arrow up goes to the one before.
    expect(stepOf(quarter, "right")).toBe("up");
    expect(stepOf(both, "right")).toBe("down");
  });
});

describe("what goes into or out of something turned", () => {
  const board = (): Dashboard => {
    const dashboard = inBoth([inklet("deep", [10, 30, 60, 40])]);
    const box = findItem(dashboard.items, "box");
    if (box?.kind !== "container") throw new Error("There is no box");
    box.children.push(
      inklet("inside", [120, 110, 20, 30]),
      containerItem("back", [], { ...boxOf([5, 5, 50, 30]), rotation: 270 })
    );
    dashboard.items.push(
      containerItem("upright", [], { ...boxOf([400, 10, 100, 100]) }),
      containerItem("row", [], {
        ...boxOf([400, 200, 200, 50]),
        layoutRules: { display: "flex" },
      }),
      inklet("free", [500, 300, 61, 40])
    );
    return dashboard;
  };
  // The turns are kept for the same items, and these change in place.
  const seenNow = (dashboard: Dashboard, id: string): Box =>
    seen(structuredClone(dashboard), id);
  const into = (itemId: string, targetId: string): TreeMove => ({
    itemId,
    targetId,
    edge: "inside",
  });
  const rotationOf = (dashboard: Dashboard, id: string) => {
    const item = findItem(dashboard.items, id);
    return item?.kind === "primitive" ? undefined : item?.rotation;
  };

  it.each([
    ["free", "box", 270],
    ["free", "inner", undefined],
    ["deep", "", undefined],
    ["deep", "box", 270],
    ["inside", "upright", 90],
    ["inside", "inner", 90],
    ["back", "", undefined],
    ["upright", "box", 270],
  ])("is seen where it was: %s to '%s'", (id, goal, rotation) => {
    const dashboard = board();
    const start = seenNow(dashboard, id);
    moveInTree(dashboard, into(id, goal), definitions);

    expect(locate(dashboard.items, id)?.parent?.id ?? "").toBe(goal);
    expect(seenNow(dashboard, id)).toEqual(start);
    expect(rotationOf(dashboard, id)).toBe(rotation);
  });

  it("keeps its angle where no picture shows the container it goes to", () => {
    const hidden = containerItem("hidden", [], { rotation: 90, hidden: true });
    const dashboard = dashboardWith([
      containerItem("row", [containerItem("panel", [hidden])], {
        layoutRules: { display: "flex" },
        rotation: 90,
      }),
      inklet("free", [300, 300, 60, 40]),
    ]);
    const places = { bounds: { panel: boxOf([100, 0, 50, 50]) }, freed: [] };
    moveInTree(dashboard, into("free", "hidden"), definitions, places);

    expect(locate(dashboard.items, "free")?.parent?.id).toBe("hidden");
    expect(rotationOf(dashboard, "free")).toBe(180);
    const { x, y } = hidden;
    // Its place is a guess: as if nothing were turned.
    expect(findItem(dashboard.items, "free")).toMatchObject({
      frame: { x: 200 - x, y: 300 - y, width: 60, height: 40 },
    });
  });

  it("is let go where it was dragged to", () => {
    const before = board();
    const dragged = structuredClone(before);
    const inside = findItem(dragged.items, "inside");
    if (inside?.kind !== "widget") throw new Error("There is no such Inklet");
    inside.frame.x += 40;
    expect(movedBy(before.items, dragged.items, "inside")).toEqual({
      x: 0,
      y: 40,
    });
    const start = seenNow(dragged, "inside");
    settleDrop(dragged, "inside", undefined, definitions);

    expect(seenNow(dragged, "inside")).toEqual(start);
    // It lies directly on the container that it leaves.
    expect(dragged.items.map(({ id }) => id).slice(0, 2)).toEqual([
      "box",
      "inside",
    ]);
  });

  it("goes into a row only if it is upright there", () => {
    const dashboard = board();
    const move = into("inside", "row");
    expect(moveRefusal(dashboard, move, definitions)).toMatchObject({
      reason: "placement",
      element: { name: "inside" },
    });
    moveInTree(dashboard, move, definitions);
    expect(dashboard).toEqual(board());

    moveInTree(dashboard, into("back", "row"), definitions);
    expect(locate(dashboard.items, "back")?.parent?.id).toBe("row");
    expect(rotationOf(dashboard, "back")).toBeUndefined();
  });

  it("stays where it is if a template says where", () => {
    const text = { ...textItem("text"), expressions: { x: "{{ 5 }}" } };
    const dashboard = inBoth([text]);
    const before = structuredClone(dashboard);
    const out = into("text", "box");
    expect(moveRefusal(dashboard, out, definitions)?.reason).toBe("unturnable");
    moveInTree(dashboard, out, definitions);
    expect(dashboard).toEqual(before);

    // The two turns make none, so nothing has to be turned.
    expect(moveRefusal(dashboard, into("text", ""), definitions)).toBe(
      undefined
    );
  });

  it("turns a Text about the middle of its letters in the picture", () => {
    const placeWith = (pivots?: Record<string, { x: number; y: number }>) => {
      const dashboard = inQuarter([textItem("text")]);
      const bounds = { text: boxOf([110, 60, 40, 20]) };
      const places = { bounds, freed: [], pivots };
      moveInTree(dashboard, into("text", ""), definitions, places);
      const item = findItem(dashboard.items, "text");
      return item && itemBounds(item, bounds.text);
    };
    const known = placeWith({ text: { x: 130, y: 73 } });
    const unknown = placeWith();

    // Three pixels lower are three to the left after the turn.
    expect(known?.x).toBe((unknown?.x ?? 0) - 3);
    expect(known?.y).toBe((unknown?.y ?? 0) - 3);
  });
});

describe("a copy of something in something turned", () => {
  const NEAR = { delta: { x: 7, y: 9 } };
  const paste = (
    dashboard: Dashboard,
    data: ClipboardData,
    parentId?: string
  ): string => {
    const target = { parentId };
    const [id] = pasteItems(dashboard, data, target, NEAR, definitions);
    return id;
  };
  const moved = ([x, y, width, height]: Box): Box => [
    x + 7,
    y + 9,
    width,
    height,
  ];

  it.each(CASES)("is pasted as it is seen, from one %s", (_where, one) => {
    const { board, start, around } = one;
    const dashboard = board();
    const { item } = locate(dashboard.items, "a") ?? {};
    const outside = dashboardWith([]);
    // Another window has only what can be written down.
    const data = JSON.parse(JSON.stringify(copyItems(dashboard, ["a"])));

    expect(seen(outside, paste(outside, data))).toEqual(moved(start));
    const inside = findItem(dashboard.items, paste(dashboard, data, around));
    if (inside?.kind !== "widget" || item?.kind !== "widget") {
      throw new Error("There is no such Inklet");
    }
    expect(inside.rotation).toBe(item.rotation);
    expect(inside.frame).toMatchObject({ width: 60, height: 40 });
    expect(seen(structuredClone(dashboard), inside.id)).toEqual(moved(start));
  });

  it("brings the middle of its letters to where no picture is", () => {
    const board = () => inQuarter([textItem("text")]);
    const box = boxOf([110, 60, 40, 20]);
    const picture = {
      itemBounds: { text: box },
      itemPivots: { text: { x: 130, y: 73 } },
    };
    const data = copyItems(board(), ["text"], picture);
    const dashboard = board();
    const id = paste(dashboard, JSON.parse(JSON.stringify(data)), "box");

    // To the right and down on the display is down and to the left in here.
    expect(findItem(dashboard.items, id)).toMatchObject({
      primitive: { x: 10 + 9, y: 10 - 7 },
    });
    expect(copyItems(board(), ["text"], picture).items[0]).not.toEqual(
      copyItems(board(), ["text"]).items[0]
    );
  });

  it.each([
    ["width", { max_width: 101, fit_height: 41 }, { max_width: "{{ 161 }}" }],
    ["height", { max_width: 161 }, { fit_height: "{{ 41 }}" }],
  ])("goes by the box of a text with a template for its %s", (...box) => {
    const [, sides, expressions] = box;
    const place = { x: 70, y: 40, anchor: "lt" };
    const text = primitiveItem("text", "text", { ...place, ...sides });
    text.expressions = expressions;
    const picture = {
      itemBounds: { text: boxOf([170, 90, 161, 41]) },
      itemPivots: { text: { x: 190, y: 105 } },
    };
    // Its middle (250, 110) is seen at (240, 200), and it turns about that from now on.
    const outside = { primitive: { x: 160, y: 180, rotation: 90 } };

    const { items } = copyItems(inQuarter([text]), ["text"], picture);
    expect(items[0]).toMatchObject(outside);
    const dashboard = inQuarter([text]);
    dissolveGroup(dashboard, "box", picture);
    expect(findItem(dashboard.items, "text")).toMatchObject(outside);
  });

  it("takes a whole group along, for a template or a file", () => {
    const board = inBoth([inklet("a", [10, 30, 60, 40])]);
    const inner = findItem(board.items, "inner");
    if (inner?.kind !== "container") throw new Error("There is no container");
    inner.rotation = undefined;
    const start = seen(board, "a");
    const { items } = copyItems(board, ["inner"]);

    expect(items).toMatchObject([{ rotation: 90, children: inner.children }]);
    expect(seen(dashboardWith(items), "a")).toEqual(start);
  });

  it("goes into a layout only if it is upright there", () => {
    const row = containerItem("row", [inklet("a", [0, 0, 60, 40])], {
      layoutRules: { display: "flex" },
      rotation: 90,
    });
    const dashboard = dashboardWith([row, inklet("free", [500, 0, 60, 40])]);
    const { items, ...data } = copyItems(dashboard, ["a"]);
    const free = copyItems(dashboard, ["free"]).items;
    expect(pasteRefusal(dashboard, items, "row", definitions)).toBe(undefined);
    expect(pasteRefusal(dashboard, free, "row", definitions)).toMatchObject({
      reason: "placement",
    });

    const target = { parentId: "row" };
    const all = { ...data, items };
    const [id] = pasteIntoLayout(dashboard, all, target, definitions);
    expect(locate(dashboard.items, id)?.parent?.id).toBe("row");
    const copy = findItem(dashboard.items, id);
    expect(copy && ownRotation(copy)).toBe(0);
  });

  it("begins where it is let go with the size that a layout gave it", () => {
    const row = containerItem("row", [inklet("a", [0, 0, 60, 40])], {
      layoutRules: { display: "flex" },
      rotation: 90,
    });
    const source = dashboardWith([row]);
    const large = structuredClone(row);
    large.children = [inklet("a", [0, 0, 120, 40])];
    const places = {
      bounds: { row: boxOf([100, 50, 200, 120]), a: boxOf([100, 50, 120, 40]) },
      freed: [{ container: large, changed: [] }],
    };
    const data = withPlaces(copyItems(source, ["a"]), places);
    const dashboard = dashboardWith([]);
    const anchor = { x: 300, y: 100 };
    const [id] = pasteItems(dashboard, data, {}, { anchor }, definitions);

    expect(seen(dashboard, id)).toEqual([300, 100, 40, 120]);
  });

  it("lies beside the original as it is seen when it is duplicated", () => {
    const dashboard = inQuarter([inklet("a", [20, 30, 60, 40])]);
    const [x, y, ...size] = seen(dashboard, "a");
    const [id] = duplicateItems(dashboard, ["a"], definitions);

    const place = seen(structuredClone(dashboard), id);
    expect(place).toEqual([x + 8, y + 8, ...size]);

    // The angle is enough where no picture says where the containers are.
    const box = containerItem("box", [inklet("b", [20, 30, 60, 40])], {
      rotation: 90,
    });
    const arranged = dashboardWith([
      containerItem("row", [containerItem("panel", [box])], {
        layoutRules: { display: "flex" },
      }),
    ]);
    const [copy] = duplicateItems(arranged, ["b"], definitions);
    expect(findItem(arranged.items, copy)).toMatchObject({
      frame: { x: 28, y: 22 },
    });
  });
});

describe("a turned group that is dissolved", () => {
  it.each([90, 270] as const)("leaves everything as it is seen at %s", (at) => {
    const dashboard = inQuarter([
      inklet("a", [20, 30, 60, 41]),
      inklet("b", [100, 110, 20, 30], 90),
    ]);
    const box = findItem(dashboard.items, "box");
    if (box?.kind !== "container") throw new Error("There is no box");
    box.rotation = at;
    const start = ["a", "b"].map((id) => seen(structuredClone(dashboard), id));

    expect(ungroupRefusal(dashboard, "box", definitions)).toBeUndefined();
    expect(dissolveGroup(dashboard, "box")).toEqual(["a", "b"]);
    const end = ["a", "b"].map((id) => seen(structuredClone(dashboard), id));
    expect(end).toEqual(start);
  });

  it("stays when a template says where one is, and that one is not copied", () => {
    const text = { ...textItem("text"), expressions: { x: "{{ 5 }}" } };
    const dashboard = inQuarter([text]);
    const refusal = { reason: "unturnable", name: text.name };

    expect(ungroupRefusal(dashboard, "box", definitions)).toEqual(refusal);
    expect(copyRefusal(dashboard, ["text"], definitions)).toEqual(refusal);
    // The group itself can be copied with all that is in it, selected or not.
    for (const ids of [["box"], ["box", "text"]]) {
      expect(copyRefusal(dashboard, ids, definitions)).toBeUndefined();
    }

    // One that was a container before stays one, with its turn and all in it.
    const box = findItem(dashboard.items, "box");
    if (box?.kind !== "container") throw new Error("There is no box");
    box.savedBackground = null;
    expect(ungroupRefusal(dashboard, "box", definitions)).toBeUndefined();
    expect(dissolveGroup(dashboard, "box")).toEqual(["box"]);
    expect(dashboard.items).toMatchObject([
      { grouped: false, rotation: 90, children: [text] },
    ]);
  });
});

describe("something new in something turned", () => {
  /** Around (250, 100), which is in every container here. */
  const PLACE: Box = [220, 80, 60, 40];
  const ACROSS: Box = [230, 70, 40, 60];
  const inHalf = (): Dashboard => {
    const dashboard = inQuarter([]);
    const [box] = dashboard.items;
    if (box?.kind === "container") box.rotation = 180;
    return dashboard;
  };

  it.each<[string, Dashboard, string, Box]>([
    ["at 90", inQuarter([]), "box", ACROSS],
    ["at 180", inHalf(), "box", PLACE],
    ["at 270 in 90", inBoth([]), "inner", PLACE],
  ])("is turned with it where it is let go %s", (_where, board, id, place) => {
    insertOnDisplay(board, inklet("new", PLACE), id, definitions);

    expect(locate(board.items, "new")?.parent?.id).toBe(id);
    expect(findItem(board.items, "new")).toMatchObject({ rotation: undefined });
    expect(seen(board, "new")).toEqual(place);
  });

  it("is held inside the display with the size that is seen", () => {
    const letGo = (point: Position, box: Box, id = "box"): Box => {
      const dashboard = inQuarter([]);
      const item = inklet("new", box);
      centerInTurned(dashboard, item, id, point);
      insertOnDisplay(dashboard, item, id, definitions);
      return seen(dashboard, "new");
    };
    // An upright one was already pushed away from the edge, to 0 and 40.
    const pushed: Box = [0, 40, 160, 120];

    expect(letGo({ x: 65, y: 100 }, pushed)).toEqual([5, 20, 120, 160]);
    expect(letGo({ x: 30, y: 100 }, pushed)).toEqual([0, 20, 120, 160]);
    // An upright container leaves it where it is.
    expect(letGo({ x: 65, y: 100 }, pushed, "")).toEqual(pushed);
  });

  it("is a photo that lies as its container, where a paste keeps its look", () => {
    const [x, y, xsize, ysize] = PLACE;
    const image = primitiveItem("dlimg", "photo", { x, y, xsize, ysize });
    const addedTo = (item: StudioItem): [Box, number] => {
      const dashboard = inQuarter([]);
      const data = { items: [item] };
      const placement = { delta: { x: 0, y: 0 } };
      const target = { parentId: "box" };
      const [id] = pasteItems(dashboard, data, target, placement, definitions);
      const added = findItem(dashboard.items, id);
      return [seen(dashboard, id), added ? ownRotation(added) : NaN];
    };
    const photo = turnedWith(inQuarter([]).items, image, "box");

    expect(addedTo(photo)).toEqual([ACROSS, 0]);
    expect(addedTo(image)).toEqual([PLACE, -90]);

    const row = dashboardWith([
      containerItem("row", [], {
        layoutRules: { display: "flex" },
        rotation: 90,
      }),
    ]);
    const inRow = turnedWith(row.items, image, "row");
    expect(pasteRefusal(row, [inRow], "row", definitions)).toBeUndefined();
    expect(pasteRefusal(row, [image], "row", definitions)).toMatchObject({
      reason: "placement",
    });
  });
});
