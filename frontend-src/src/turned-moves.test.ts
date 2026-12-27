import { describe, expect, it } from "vitest";
import { alignInParent } from "./align";
import { applyMoves, planAlign, planDistribute } from "./align-selection";
import { setDisplayNumber } from "./dashboard-ops";
import { itemBounds, workingArea } from "./geometry";
import { nudgeItems, snappedStep } from "./nudge";
import {
  movedGuides,
  moveSelection,
  moveTargets,
  snapTargetsFor,
} from "./selection-gesture";
import type { PicturedTurns } from "./seen-places";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions as definitions,
  primitiveItem,
  rectangleItem,
  widgetItem,
} from "./test-support";
import type { Dashboard, ItemBounds, StudioItem } from "./types";

type Box = [x: number, y: number, width: number, height: number];

const boxOf = ([x, y, width, height]: Box): ItemBounds => ({
  x,
  y,
  width,
  height,
});

const inklet = (id: string, box: Box, rotation = 0): StudioItem => ({
  ...widgetItem(id),
  frame: boxOf(box),
  ...{ rotation },
});

const shape = (
  id: string,
  [x, y, width, height]: Box,
  rotation: number | null = null
): StudioItem =>
  rectangleItem(id, {
    x_start: x,
    y_start: y,
    x_end: x + width - 1,
    y_end: y + height - 1,
    rotation,
  });

const measure = () => undefined;
const movable = () => true;
const placesOf = ({ items }: Dashboard): number[][] =>
  items.map((item) => {
    const { x, y } = itemBounds(item);
    return [x, y];
  });

/** Drags the first element, and says where it is then and the lines it shares. */
const dragged = (
  dashboard: Dashboard,
  dx: number,
  dy = 0,
  picture?: PicturedTurns
) => {
  const { id } = dashboard.items[0];
  const measured = picture ? () => picture.itemBounds[id] : measure;
  const targets = moveTargets(dashboard, [id], measured, definitions, picture);
  const snap = snapTargetsFor(dashboard, [id], id, measured, picture);
  const moved = moveSelection(targets, id, dx, dy, dashboard, true, snap);
  const { x, y } = itemBounds(moved[0], measured(moved[0]));
  return { x, y, guides: snap ? movedGuides(targets, moved, snap) : [] };
};

const aligned = (dashboard: Dashboard) => {
  const ids = dashboard.items.map(({ id }) => id);
  const options = { target: "selection", measure, movable } as const;
  const run = (moves: ReturnType<typeof planAlign>): number[][] => {
    const next = structuredClone(dashboard);
    applyMoves(next, moves, definitions);
    return placesOf(next);
  };
  return {
    left: run(planAlign(dashboard, ids, "left", options)),
    spread: run(planDistribute(dashboard, ids, "horizontal", options)),
  };
};

// Turned by 90 degrees it is seen at (125, 75) with 50 x 100 pixels.
const LYING: Box = [100, 100, 100, 50];

describe("something at a quarter turn is moved by the box that is seen", () => {
  const besideNeighbor = (turned: StudioItem) =>
    dashboardWith([turned, shape("beside", [243, 250, 11, 20])], {
      snapSize: 10,
    });

  it.each([
    ["an Inklet at the grid", inklet("a", LYING, 90), 13, 115],
    ["an element at a neighbor", shape("a", LYING, 90), 116, 218],
    // The grid would take its left edge from there to 240.
    ["and keeps an exact hit", inklet("a", LYING, 90), 118, 218],
  ])("%s", (_what, turned, dx, x) => {
    expect(dragged(besideNeighbor(turned), dx)).toMatchObject({ x });
  });

  it.each([
    ["with its own angle", { rotation: 90 }, undefined],
    // Only the picture knows what the template gives.
    ["with an angle from a template", { rotation: 0 }, "{{ 90 }}"],
  ])(
    "a Text %s, about a point that is not its middle",
    (_what, stored, own) => {
      const text = primitiveItem("text", "a", { x: 100, y: 100, ...stored });
      if (own) text.expressions = { rotation: own };
      const picture = {
        itemBounds: { a: boxOf(LYING) },
        itemPivots: { a: { x: 150, y: 115 } },
        itemRotations: { a: 90 },
      };

      // It is seen from 115 to 165, so it has left the display at 400 and at -50.
      const at = (dx: number) =>
        dragged(besideNeighbor(text), dx, 0, picture).x;
      expect([at(126), at(9999), at(-9999)]).toEqual([228, 385, -65]);
    }
  );

  it("and does not leave the display for an exact hit", () => {
    const board = dashboardWith(
      [inklet("a", LYING, 90), shape("outside", [420, 250, 11, 20])],
      { snapSize: 10 }
    );

    // Its left edge would be at 420. It stops at 400.
    expect(dragged(board, 295).x).toBe(375);
  });

  it("and goes to a column, with the mouse and with Shift and an arrow", () => {
    // The columns are 58 pixels wide and begin at 8, 74, 140, 206 and so on.
    const columnGrid = { columns: 12, rows: 8, margin: 8, gap: 8 };
    const board = () =>
      dashboardWith([inklet("a", LYING, 90)], {
        width: 800,
        height: 480,
        columnGrid,
      });

    expect(dragged(board(), 12).x).toBe(115);

    const pressed = board();
    const step = snappedStep(pressed, ["a"], "right", measure, movable);
    const area = workingArea(pressed);
    nudgeItems(pressed, ["a"], step, 0, area, movable, definitions);
    expect(placesOf(pressed)).toEqual([[115, 100]]);

    nudgeItems(pressed, ["a"], 9999, 0, area, movable, definitions);
    // It is seen from 800 on.
    expect(placesOf(pressed)).toEqual([[775, 100]]);
  });

  it("and is aligned and spread with others, on whole pixels", () => {
    const board = dashboardWith([
      shape("first", [20, 0, 10, 10]),
      // Its middle is between two pixels, and it is seen at (60, 89) with 21 x 42.
      shape("odd", [50, 100, 41, 20], 90),
      inklet("last", LYING, 270),
    ]);

    // The last one is seen from 125 to 175.
    expect(aligned(board)).toEqual({
      left: [
        [20, 0],
        [10, 100],
        [-5, 100],
      ],
      spread: [
        [20, 0],
        [57, 100],
        [100, 100],
      ],
    });
  });

  it("and is put in a corner of its container", () => {
    const child = inklet("child", LYING, 90);
    const parent = containerItem("parent", [child], {
      width: 300,
      height: 200,
    });
    const dashboard = dashboardWith([parent]);

    alignInParent(dashboard, "child", "rb", definitions);

    // It is seen at (250, 100) there.
    expect(itemBounds(child)).toEqual(boxOf([225, 125, 100, 50]));
  });

  it("and stays in a new padding, with the side that is too long made shorter", () => {
    const dashboard = dashboardWith([
      inklet("moved", [0, 0, 100, 50], 90),
      // It is seen at (170, -25) with 60 x 350 pixels.
      inklet("long", [25, 120, 350, 60], 90),
    ]);

    setDisplayNumber(dashboard, "padding", 30, definitions);

    // They are seen at (30, 30) with 50 x 100 and at (170, 30) with 60 x 240.
    expect(dashboard.items.map((item) => itemBounds(item))).toEqual([
      boxOf([5, 55, 100, 50]),
      boxOf([80, 120, 240, 60]),
    ]);
  });
});

describe("an element at 37 degrees", () => {
  it("is moved as if it were upright", () => {
    const results = [37, null].map((rotation) => {
      const board = () =>
        dashboardWith([
          shape("a", LYING, rotation),
          shape("b", [243, 250, 11, 20]),
          shape("c", [330, 10, 40, 40]),
        ]);
      const pressed = board();
      const area = workingArea(pressed);
      nudgeItems(pressed, ["a"], 9999, 0, area, movable, definitions);
      const padded = board();
      setDisplayNumber(padded, "padding", 110, definitions);
      const cornered = board();
      alignInParent(cornered, "a", "rb", definitions);
      return [
        dragged(board(), 41, 7),
        dragged(board(), 9999),
        aligned(board()),
        ...[pressed, padded, cornered].map(placesOf),
      ];
    });

    expect(results[0]).toEqual(results[1]);
  });
});
