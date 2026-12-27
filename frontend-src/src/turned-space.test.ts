import { describe, expect, it } from "vitest";
import cases from "../../tests/fixtures/quarter_turns.json";
import { canvasFrames } from "./canvas-frames";
import {
  containerItem,
  primitiveItem,
  textItem,
  widgetItem,
} from "./test-support";
import {
  boundsOf,
  framePoint,
  NO_TURN,
  ownRotation,
  turnAbout,
  turnBack,
  turnBox,
  turnedFrame,
  turnPoint,
  turnsAround,
  turnVector,
  type Turn,
} from "./turned-space";
import type { ItemBounds, StudioItem } from "./types";

interface TurnedBox extends ItemBounds {
  rotation: number;
}

/** Containers inside of each other, whose places are those on the display. */
const nested = (
  [frame, ...inner]: TurnedBox[],
  around = { x: 0, y: 0 }
): StudioItem => {
  if (!frame) return textItem("deep");
  const place = { x: frame.x - around.x, y: frame.y - around.y };
  const id = `at-${inner.length}`;
  return containerItem(id, [nested(inner, frame)], { ...frame, ...place });
};

const turnOf = (
  items: StudioItem[],
  id: string,
  pictured: Record<string, ItemBounds> = {}
): Turn | undefined =>
  turnsAround(items, canvasFrames(items, pictured)).get(id);

describe("what is in turned containers", () => {
  // The backend is checked with the same file.
  it.each(cases)("lands where the backend draws it: $case", (one) => {
    const turn = turnOf([nested(one.frames)], "deep") ?? NO_TURN;
    const { x, y, width, height } = one.box;
    const upright = [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ];

    const corners = upright.map((corner) => turnPoint(turn, corner));

    expect(corners).toEqual(one.corners.map(([x, y]) => ({ x, y })));
    expect(turnBox(turn, one.box)).toEqual(one.turnedBox);
    const back = turnBack(turn);
    expect(corners.map((corner) => turnPoint(back, corner))).toEqual(upright);
    expect(turnBox(back, one.turnedBox)).toEqual(one.box);
  });

  it("can be upright and still at another place", () => {
    const [{ frames }] = cases.filter((one) => one.case.includes("upright at"));
    const turn = turnOf([nested(frames)], "deep") ?? NO_TURN;
    const box = { x: -10, y: -5, width: 20, height: 10 };
    const pivot = { x: 0, y: 0 };

    expect(turn).toEqual({ degrees: 0, x: 10, y: 10 });
    expect(turnVector(turn, { x: 3, y: 4 })).toEqual({ x: 3, y: 4 });
    expect(turnBack(turn)).toEqual({ degrees: 0, x: -10, y: -10 });
    expect(turnedFrame({ box, pivot, degrees: 37 }, turn)).toEqual({
      box: { x: 0, y: 5, width: 20, height: 10 },
      pivot: { x: 10, y: 10 },
      degrees: 37,
    });
  });

  it("goes by the picture in an automatic layout, and by the stored place elsewhere", () => {
    const small = { width: 40, height: 20 };
    const turned = {
      ...containerItem("turned", [textItem()], { x: 0, y: 0, ...small }),
      rotation: 90,
    };
    const cell = containerItem("cell", [turned]);
    const row = containerItem("row", [cell], {
      layoutRules: { display: "flex" },
    });
    const pictured = { turned: { x: 150, y: 70, ...small } };

    const arranged = turnOf([row], "text", pictured) ?? NO_TURN;
    const free = turnOf([turned], "text", pictured) ?? NO_TURN;

    expect(turnPoint(arranged, { x: 150, y: 70 })).toEqual({ x: 180, y: 60 });
    expect(turnPoint(free, { x: 0, y: 0 })).toEqual({ x: 30, y: -10 });
    expect(turnOf([row], "turned", pictured)).toEqual(NO_TURN);
    // Nobody knows its place before the first picture.
    expect(turnOf([row], "text")).toBeUndefined();
  });

  it("is worked out once for each picture and dashboard", () => {
    const items = [containerItem("box", [textItem()])];
    const frames = {};
    const first = turnsAround(items, frames);

    expect(turnsAround(items, frames)).toBe(first);
    expect(turnsAround([...items], frames)).not.toBe(first);
  });
});

it.each([
  [90, { x: -4, y: 3 }],
  [180, { x: -3, y: -4 }],
  [270, { x: 4, y: -3 }],
  [-90, { x: 4, y: -3 }],
])("a move turned by %i degrees and back is the move", (degrees, seen) => {
  const turn = turnAbout({ x: 50, y: 80 }, degrees);

  expect(turnVector(turn, { x: 3, y: 4 })).toEqual(seen);
  expect(turnVector(turnBack(turn), seen)).toEqual({ x: 3, y: 4 });
});

describe("the frame of an element", () => {
  const box = { x: 20, y: 10, width: 41, height: 20 };

  it("adds its own angle to those around it, about its own point", () => {
    const around = turnAbout({ x: 100, y: 100 }, 90);
    const own = { box, pivot: { x: 30, y: 15 }, degrees: 37 };

    // (30, 15) lands at (185, 30), and the box keeps its distance to it.
    expect(turnedFrame(own, around)).toEqual({
      box: { x: 175, y: 25, width: 41, height: 20 },
      pivot: { x: 185, y: 30 },
      degrees: 127,
    });
    expect(turnedFrame({ ...own, degrees: -90 }, around).degrees).toBe(0);
    expect(turnedFrame({ ...own, degrees: -90 }, NO_TURN).degrees).toBe(-90);
  });

  it("has whole bounds at a quarter turn, and close ones at another angle", () => {
    expect(framePoint(box)).toEqual({ x: 40, y: 20 });
    const quarter = { box, pivot: framePoint(box), degrees: -90 };
    expect(boundsOf(quarter)).toEqual({ x: 30, y: -1, width: 20, height: 41 });

    const square = { x: 0, y: 0, width: 10, height: 10 };
    const eighth = { box: square, pivot: { x: 5, y: 5 }, degrees: 45 };
    const { x, width } = boundsOf(eighth);
    expect(x).toBeCloseTo(5 - Math.sqrt(50));
    expect(width).toBeCloseTo(2 * Math.sqrt(50));
  });

  it("knows the stored angle of every kind", () => {
    const text = primitiveItem("text", "a", { rotation: -37 });

    expect(ownRotation(text)).toBe(-37);
    expect(ownRotation({ ...widgetItem(), rotation: 90 })).toBe(90);
    expect(ownRotation({ ...containerItem(), rotation: 270 })).toBe(270);
    expect(ownRotation(widgetItem())).toBe(0);
  });
});
