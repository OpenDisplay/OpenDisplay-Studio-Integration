import { describe, expect, it } from "vitest";
import shared from "../../tests/fixtures/rehung_items.json";
import { itemBounds } from "./item-box";
import { canRehang, rehung } from "./rehung";
import type { Position } from "./rotation";
import { seenPlaces } from "./seen-places";
import {
  containerItem,
  primitiveDefinitions,
  primitiveItem,
  textItem,
  widgetItem,
} from "./test-support";
import { NO_TURN, turnAbout, turnsAround, type Turn } from "./turned-space";
import type { ItemBounds, StudioItem } from "./types";

type Frame = Pick<ItemBounds, "width" | "height"> & { rotation: number };

/** What is around an item in containers inside of each other, the outermost first. */
const surroundings = (frames: Frame[]): Turn => {
  const item = frames.reduceRight<StudioItem>(
    (inner, frame, index) =>
      containerItem(`${index}`, [inner], { x: 0, y: 0, ...frame } as object),
    textItem("deep")
  );
  return turnsAround([item], {}).get("deep") ?? NO_TURN;
};

/** Where the middle of the ink is after the item was moved: that has no angle. */
const middleAfter = (
  before: StudioItem,
  after: StudioItem,
  middle: Position
): Position => {
  const [from, to] = [itemBounds(before), itemBounds(after)];
  return { x: middle.x + to.x - from.x, y: middle.y + to.y - from.y };
};

const ways = Object.entries(shared.ways).map(([name, { from, to }]) => ({
  name,
  from: surroundings(from),
  to: surroundings(to),
}));
const items = Object.entries(shared.items).map(([name, item]) => ({
  name,
  before: item.before as unknown as StudioItem,
  after: item.after as Record<string, object>,
  middle: "middle" in item ? item.middle : undefined,
}));

describe("what goes to another container", () => {
  // `tests/test_rehung_items.py` compares the pixels before and after.
  it.each(items)("is drawn at the same place: $name", (item) => {
    for (const { name, from, to } of ways) {
      const moved = rehung(item.before, from, to, item.middle);

      expect(moved, name).toEqual({ ...item.before, ...item.after[name] });
    }
  });

  it.each(items)("comes back as it was: $name", (item) => {
    for (const { name, from, to } of ways) {
      const there = rehung(item.before, from, to, item.middle);
      // The middle goes along with the item.
      const middle =
        item.middle && middleAfter(item.before, there, item.middle);

      expect(rehung(there, to, from, middle), name).toEqual(item.before);
    }
  });

  it("keeps an angle of its own that is no quarter turn", () => {
    const tilted = primitiveItem("rectangle", "tilted", {
      ...{ x_start: 30, y_start: 40, x_end: 90, y_end: 59 },
      rotation: 37,
    });
    const around = turnAbout({ x: 150, y: 100 }, 90);
    const seen = (item: StudioItem): StudioItem => ({
      ...containerItem("box", [item], { x: 0, y: 0, width: 300, height: 200 }),
      rotation: 90,
    });

    const free = rehung(tilted, around, NO_TURN);

    expect(free).toMatchObject({ primitive: { rotation: 127 } });
    const { pivot } = seenPlaces([seen(tilted)]).frameOf(
      tilted,
      itemBounds(tilted)
    );
    const { x, y } = seenPlaces([free]).frameOf(free, itemBounds(free)).pivot;
    expect(Math.abs(x - pivot.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(y - pivot.y)).toBeLessThanOrEqual(0.5);
  });
});

describe("what can go to another container", () => {
  const can = (item: StudioItem, angle: number): boolean =>
    canRehang(item, angle, primitiveDefinitions);
  const driven = (key: string): StudioItem => ({
    ...textItem("driven"),
    expressions: { [key]: "{{ 1 }}" },
  });

  it("is all that Studio can turn and move", () => {
    const inside = containerItem("box", [driven("x")]);
    for (const item of [textItem(), widgetItem(), inside, driven("value")]) {
      expect(can(item, 90)).toBe(true);
    }
    for (const item of [
      primitiveItem("debug_grid", "grid"),
      driven("rotation"),
      driven("x"),
    ]) {
      expect(can(item, 90), item.name).toBe(false);
      expect(can(item, -360), item.name).toBe(true);
    }
  });
});
