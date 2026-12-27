import { describe, expect, it } from "vitest";
import {
  insertionRefusal,
  moveInTree,
  moveRefusal,
  refusalText,
  rotationNotice,
  ungroupRefusal,
  type TreeMove,
} from "./automatic-children";
import { pasteTarget } from "./clipboard";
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
const COPYING: Operation[] = ["copy", "cut", "save-template", "export-group"];
const WORKING: Operation[] = [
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
const ALL = [...TOGETHER, ...ALONE, ...COPYING, ...WORKING];

const refusedFor = (items: StudioItem[], ids: string[]): Operation[] => {
  const policy = designPolicy(items);
  return ALL.filter((operation) => !policy.allows(operation, ids));
};

describe("what does not work yet with something turned", () => {
  it.each([
    ["the turned element itself", ["inklet", "box"], []],
    ["elements in it", ["inside", "deep"], COPYING],
    [
      "one in it and one beside it",
      ["free", "deep"],
      [...TOGETHER, ...COPYING],
    ],
    ["an upright one", ["free", "kept", "upright"], []],
  ])("is off for %s", (_what, ids, refused) => {
    const { items } = board();

    expect(refusedFor(items, ids)).toEqual(refused);
    expect(designPolicy(items).isHeldByRotation(ids)).toBe(refused.length > 0);
  });

  it("is off for elements that are turned differently", () => {
    const inner = turned(containerItem("inner", [textItem("deep")]));
    const nested = board({ children: [textItem("inside"), inner] });
    expect(refusedFor(nested.items, ["inside", "deep"])).toEqual([
      ...TOGETHER,
      ...COPYING,
    ]);
  });

  it("is the same in a turned row as in an upright one, but for copying", () => {
    const layoutRules = { display: "flex" } as const;
    const { items } = board({ layoutRules });
    const upright = items.map((item) =>
      item.id === "box" ? { ...item, rotation: undefined } : item
    );
    for (const id of ["inside", "inner", "deep"]) {
      const works = refusedFor(upright, [id]);
      const same = ALL.filter(
        (one) => works.includes(one) || COPYING.includes(one)
      );
      expect(refusedFor(items, [id]), id).toEqual(same);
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

  it("is said with the number fields only where there are some", () => {
    const rows = board({ layoutRules: { display: "flex" } });
    const noticeOf = ({ items }: ReturnType<typeof board>, ...ids: string[]) =>
      rotationNotice(designPolicy(items), ids);

    expect(noticeOf(board(), "inside")).toMatch(/rotated\. Position and size/);
    expect(noticeOf(rows, "inside")).toMatch(/rotated\.$/);
    expect(noticeOf(board(), "inside", "free")).toMatch(/^Some .* rotated\.$/);
    expect(noticeOf(board(), "inklet")).toBe("");
    expect(noticeOf(board(), "free")).toBe("");
  });
});

describe("a turned container", () => {
  const reasonFor = (move: TreeMove): string | undefined =>
    moveRefusal(board(), move, definitions)?.reason;

  it("lets nothing in or out", () => {
    const moves: [string, string][] = [
      ["free", "box"],
      ["free", "inner"],
      ["deep", ""],
      ["deep", "upright"],
      ["inside", "inner"],
    ];
    for (const [itemId, targetId] of moves) {
      const move = { itemId, targetId, edge: "inside" } as const;
      expect(reasonFor(move), `${itemId} to ${targetId}`).toBe("rotated");
      const dashboard = board();
      moveInTree(dashboard, move, definitions);
      expect(dashboard).toEqual(board());
    }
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
        isBesideItself: true,
      })
    ).toBeUndefined();
  });

  it("is ungrouped only where it stays a container", () => {
    const reasonOf = (box: Partial<ContainerItem>) =>
      ungroupRefusal(board({ grouped: true, ...box }), "box", definitions)
        ?.reason;

    expect(reasonOf({})).toBe("rotated");
    expect(reasonOf({ savedBackground: null })).toBeUndefined();
  });

  it("gets a paste beside it, but not at a place in it", () => {
    const nested = board({
      children: [
        textItem("inside"),
        turned(containerItem("inner", [textItem("deep")])),
      ],
    });
    for (const dashboard of [board(), nested]) {
      for (const id of ["box", "inside", "inner", "deep"]) {
        expect(pasteTarget(dashboard, [id]), id).toEqual({
          parentId: undefined,
          afterId: "box",
        });
      }
      // The place is given where the menu was opened, or a template was let go.
      const refusal = insertionRefusal(
        dashboard,
        [containerItem("copy")],
        "inner",
        definitions
      );
      expect(refusal?.reason).toBe("rotated");
    }
    expect(pasteTarget(board(), ["upright"])).toEqual({ parentId: "upright" });
  });
});
