import { describe, expect, it } from "vitest";
import {
  insertionRefusal,
  moveRefusal,
  refusalText,
  rotationNotice,
  type TreeMove,
} from "./automatic-children";
import { pasteTarget, targetOfNew, targetOfTemplate } from "./clipboard";
import { designPolicy } from "./design-policy";
import { dropPlaceAt } from "./drop-place";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions as definitions,
  textItem,
  widgetItem,
} from "./test-support";
import type { ContainerItem, StudioItem } from "./types";

type Operation = Parameters<ReturnType<typeof designPolicy>["allows"]>[0];

const turned = <Item extends StudioItem>(item: Item): Item => ({
  ...item,
  rotation: 90,
});

/** `box` and `inklet` are turned. `deep` is in an upright container in the box. */
const board = (box: Partial<ContainerItem> = {}) =>
  dashboardWith([
    turned(
      containerItem(
        "box",
        [textItem("inside"), containerItem("inner", [textItem("deep")])],
        { width: 200, height: 200, ...box }
      )
    ),
    turned(widgetItem("inklet")),
    containerItem("upright", [textItem("kept")], { x: 500 }),
    textItem("free"),
  ]);

const TOGETHER: Operation[] = [
  "drag",
  "align-left",
  "distribute-vertical",
  "nudge-left",
  "nudge-up-snap",
];
const ALONE: Operation[] = ["resize", "align"];
const WORKING: Operation[] = [
  "copy",
  "cut",
  "save-template",
  "export-group",
  "structure",
  "turn",
  "turn-right",
  "place",
  "size",
  "duplicate",
  "delete-item",
  "move-up",
  "group",
  "paste",
];
const ALL = [...TOGETHER, ...ALONE, ...WORKING];

const refusedFor = (items: StudioItem[], ids: string[]): Operation[] => {
  const policy = designPolicy(items);
  return ALL.filter((operation) => !policy.allows(operation, ids));
};

describe("what does not work with something turned", () => {
  it.each([
    ["the turned element itself", ["inklet", "box"], []],
    ["elements in it", ["inside", "deep"], []],
    ["one in it and one beside it", ["free", "deep"], TOGETHER],
    ["an upright one", ["free", "kept", "upright"], []],
  ])("is off for %s", (_what, ids, refused) => {
    const { items } = board();

    expect(refusedFor(items, ids)).toEqual(refused);
    expect(designPolicy(items).isHeldByRotation(ids)).toBe(refused.length > 0);
  });

  it("is off for elements that are turned differently", () => {
    const inner = turned(containerItem("inner", [textItem("deep")]));
    const nested = board({ children: [textItem("inside"), inner] });
    expect(refusedFor(nested.items, ["inside", "deep"])).toEqual(TOGETHER);
  });

  it("is the same in a turned row as in an upright one", () => {
    const layoutRules = { display: "flex" } as const;
    const { items } = board({ layoutRules });
    const upright = items.map((item) =>
      item.id === "box" ? { ...item, rotation: undefined } : item
    );
    for (const id of ["inside", "inner", "deep"]) {
      const works = refusedFor(upright, [id]);
      expect(refusedFor(items, [id]), id).toEqual(works);
      expect(works).not.toContain("drag");
    }
  });

  it("changes nothing for single primitives, as they could be turned before", () => {
    const text = textItem("text");
    const free = { ...text, expressions: { rotation: "{{ 90 }}" } };
    for (const item of [
      { ...text, primitive: { ...text.primitive, rotation: 90 } },
      { ...text, primitive: { ...text.primitive, rotation: 37 } },
      free,
    ]) {
      const items = [containerItem("upright", [item])];

      expect(refusedFor(items, ["text"])).toEqual([]);
      expect(designPolicy(items).isHeldByRotation(["text"])).toBe(false);
    }
  });

  it("is said only for a selection that cannot be moved together", () => {
    const noticeOf = ({ items }: ReturnType<typeof board>, ...ids: string[]) =>
      rotationNotice(designPolicy(items), ids);

    expect(noticeOf(board(), "inside", "free")).toMatch(/one at a time/);
    expect(noticeOf(board(), "inside", "deep")).toBe("");
    expect(noticeOf(board(), "inside")).toBe("");
    expect(noticeOf(board(), "inklet")).toBe("");
    expect(noticeOf(board(), "free")).toBe("");
  });
});

describe("a turned container", () => {
  const reasonFor = (move: TreeMove): string | undefined =>
    moveRefusal(board(), move, definitions)?.reason;

  it("lets nothing new in", () => {
    for (const goal of ["box", "inner"]) {
      const refusal = insertionRefusal(
        board(),
        [textItem("new")],
        goal,
        definitions
      );
      expect(refusal && refusalText(refusal)).toMatch(/something rotated/);
    }
    const scene = {
      dashboard: board(),
      definitions,
      measure: () => undefined,
      edge: 0,
    };
    const center = { x: 150, y: 150 };
    expect(dropPlaceAt(scene, textItem("new"), center).kind).toBe("refused");
    // A template stands as it is drawn in the library.
    expect(dropPlaceAt(scene, containerItem("new"), center, true)).toEqual({
      kind: "absolute",
      containerId: "inner",
    });
  });

  it("still changes its order, moves itself and gets a copy in it", () => {
    expect(
      reasonFor({ itemId: "inside", targetId: "inner", edge: "after" })
    ).toBeUndefined();
    expect(
      reasonFor({ itemId: "box", targetId: "upright", edge: "inside" })
    ).toBeUndefined();
    expect(
      insertionRefusal(board(), [textItem("inside")], "box", definitions, {
        isFitted: true,
      })
    ).toBeUndefined();
  });

  it("gets a paste in it, and what is new beside it", () => {
    expect(pasteTarget(board(), ["box"])).toEqual({ parentId: "box" });
    expect(pasteTarget(board(), ["deep"])).toEqual({
      parentId: "inner",
      afterId: "deep",
    });
    for (const id of ["box", "inside", "deep"]) {
      expect(targetOfNew(board(), [id]), id).toEqual({ afterId: "box" });
    }
    expect(targetOfNew(board(), ["upright"])).toEqual({ parentId: "upright" });

    // A template is asked for with the row selected, and goes in if it is turned alike.
    const row = board({ layoutRules: { display: "flex" } });
    const spotOf = (template: StudioItem) =>
      targetOfTemplate(row, ["box"], template, definitions);
    expect(spotOf(turned(containerItem("t")))).toEqual({ parentId: "box" });
    expect(spotOf(containerItem("t"))).toEqual({ afterId: "box" });
  });
});
