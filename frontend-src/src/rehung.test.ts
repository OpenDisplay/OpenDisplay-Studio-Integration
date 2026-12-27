import { describe, expect, it } from "vitest";
import shared from "../../tests/fixtures/rehung_items.json";
import { itemBounds } from "./item-box";
import { canRehang, rehung } from "./rehung";
import { inkMiddle, seenPlaces } from "./seen-places";
import {
  containerItem,
  primitiveDefinitions,
  primitiveItem,
  textItem,
  widgetItem,
} from "./test-support";
import type { Position } from "./rotation";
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

/** The middle as the panel has it from the picture, which reports that of the letters. */
const middleOf = (item: StudioItem, pivot?: Position): Position =>
  inkMiddle(item, {
    itemBounds: { [item.id]: itemBounds(item) },
    itemPivots: pivot && { [item.id]: pivot },
  });

const cases = shared.map(({ case: name, from, to, ...stored }) => {
  const before = stored.before as unknown as StudioItem;
  const after = { ...before, ...stored.after } as StudioItem;
  return {
    name,
    from: surroundings(from),
    to: surroundings(to),
    before,
    after,
    middle: middleOf(before, stored.middle),
    middleAfter: middleOf(after, stored.middleAfter),
  };
});

describe("what goes to another container", () => {
  // `tests/test_rehung_items.py` compares the pixels, and has the middles from the preview.
  it.each(cases)("is drawn at the same place: $name", (one) => {
    const moved = rehung(one.before, one.from, one.to, one.middle);

    expect(moved).toEqual(one.after);
  });

  it.each(cases)("comes back as it was: $name", (one) => {
    const back = rehung(one.after, one.to, one.from, one.middleAfter);

    expect(back).toEqual(one.before);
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
