import { describe, expect, it } from "vitest";
import {
  commandById,
  commandView,
  TREE_MENU,
  type CommandActions,
  type CommandContext,
} from "./commands";
import { changeLayout, setFullSide } from "./dashboard-ops";
import { designPolicy } from "./design-policy";
import { hasFullSide } from "./display-fill";
import { ownRotation } from "./rotation";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions,
  primitiveItem,
  rectangleItem,
  textItem,
  widgetItem,
} from "./test-support";
import { findItem, isAutomatic } from "./tree";
import { canTurn, turnableIds, turnRight } from "./turn-items";
import type { StudioItem } from "./types";

const withAngle = (rotation: number) =>
  primitiveItem("text", "text", { rotation });

const contextOf = (items: StudioItem[], ids: string[]): CommandContext => ({
  canUndo: false,
  canRedo: false,
  targets: ids.flatMap((id) => findItem(items, id) ?? []),
  policy: designPolicy(items),
  isTurnable: turnableIds(dashboardWith(items), ids).length > 0,
});

describe("turning by 90 degrees to the right", () => {
  it("turns each selected element by itself, of every kind", () => {
    const dashboard = dashboardWith([
      widgetItem("inklet"),
      containerItem("group", [textItem("inside")], { grouped: true }),
      withAngle(37),
      widgetItem("other"),
    ]);

    turnRight(dashboard, ["inklet", "group", "text"]);

    expect(dashboard.items.map(ownRotation)).toEqual([90, 90, 127, 0]);
    expect(findItem(dashboard.items, "inside")).toEqual(textItem("inside"));
  });

  it("turns only the outermost of what is selected", () => {
    const box = containerItem("box", [widgetItem("inside")]);
    const dashboard = dashboardWith([box]);

    turnRight(dashboard, ["inside", "box"]);

    expect(dashboard.items.map(ownRotation)).toEqual([90]);
    expect(findItem(dashboard.items, "inside")).toEqual(widgetItem("inside"));
  });

  it("is back after four turns, as it was stored", () => {
    const items = [
      widgetItem("inklet"),
      { ...widgetItem("turned"), rotation: 270 as const },
      containerItem("box", [textItem("inside")]),
      // The backend sends the angle of a container before `grouped`.
      { rotation: 270 as const, ...containerItem("stored") },
      withAngle(37),
      withAngle(-180),
      rectangleItem("bare", { rotation: undefined }),
    ].map((item, index) => ({ ...item, id: `item-${index}` }));
    const dashboard = dashboardWith(structuredClone(items));
    const ids = items.map(({ id }) => id);

    for (let turn = 0; turn < 4; turn += 1) turnRight(dashboard, ids);

    const [inklet, turned, box, stored, text, half, bare] = dashboard.items;
    expect(JSON.stringify([inklet, turned, box, stored, text])).toBe(
      JSON.stringify(items.slice(0, 5))
    );
    // Half a turn is stored in one way, and no turn at all as `null`.
    expect(half).toMatchObject({ primitive: { rotation: 180 } });
    expect(bare).toMatchObject({ primitive: { rotation: null } });
  });

  it("leaves what cannot be turned as it is", () => {
    const row = containerItem("row", [widgetItem("placed")], {
      layoutRules: { display: "flex" },
    });
    const refused: StudioItem[] = [
      { ...widgetItem("locked"), locked: true },
      primitiveItem("debug_grid", "grid"),
      containerItem("wide", [], { fillsWidth: true }),
      { ...textItem("driven"), expressions: { rotation: "{{ 90 }}" } },
    ];
    const dashboard = dashboardWith([row, ...refused, widgetItem("free")]);
    const before = structuredClone(dashboard);
    const ids = ["placed", ...refused.map(({ id }) => id)];

    turnRight(dashboard, ids);

    expect(dashboard).toEqual(before);
    expect(turnableIds(dashboard, [...ids, "free"])).toEqual(["free"]);
    expect(canTurn(row)).toBe(true);
  });
});

describe("a turn beside a layout or a full side", () => {
  it("is never stored together with what the backend refuses", () => {
    const inside = containerItem("inside", [widgetItem("deep")]);
    const dashboard = dashboardWith([containerItem("box", [inside])]);

    turnRight(dashboard, ["inside"]);
    changeLayout(dashboard, "box", "row", primitiveDefinitions);
    expect(isAutomatic(dashboard.items[0])).toBe(false);

    turnRight(dashboard, ["box"]);
    setFullSide(dashboard, "box", "fillsWidth", true);
    expect(dashboard.items[0]).toMatchObject({ rotation: 90 });
    expect(hasFullSide(dashboard.items[0])).toBe(false);
  });
});

describe("the command for it", () => {
  const command = commandById("turn-right");
  const afterCommand = (items: StudioItem[], context: CommandContext) => {
    const dashboard = dashboardWith(structuredClone(items));
    const actions: Partial<CommandActions> = {
      turnRight: (ids) => turnRight(dashboard, ids),
    };
    command.run(context, actions as CommandActions);
    return dashboard;
  };

  it("turns what it can, and is off with a reason where nothing can be turned", () => {
    const locked = { ...widgetItem("locked"), locked: true };
    const items = [widgetItem("free"), locked];
    const both = contextOf(items, ["free", "locked"]);

    expect(afterCommand(items, both).items.map(ownRotation)).toEqual([90, 0]);
    expect(commandView(command, both).title).toBe("Turn 90° to the right");
    expect(command.isEnabled({ ...both, basic: true })).toBe(false);
    const none = commandView(command, contextOf(items, ["locked"]));
    expect(none.enabled).toBe(false);
    expect(none.title).toMatch(/^This cannot be turned: it is locked/);
    expect(TREE_MENU.flat()).toContain("turn-right");
  });

  it("turns a container four times with something in it selected too", () => {
    let items: StudioItem[] = [containerItem("box", [widgetItem("inside")])];
    const angles: number[] = [];

    for (let turn = 0; turn < 4; turn += 1) {
      const context = contextOf(items, ["box", "inside"]);
      expect(command.isEnabled(context)).toBe(true);
      items = afterCommand(items, context).items;
      angles.push(ownRotation(items[0]));
    }

    expect(angles).toEqual([90, 180, 270, 0]);
    expect(findItem(items, "inside")).toEqual(widgetItem("inside"));
  });

  it("works inside something turned, and in a group in a row", () => {
    const group = (rotation?: 90) =>
      containerItem("group", [widgetItem("inside")], {
        grouped: true,
        rotation,
      });
    const row = containerItem("row", [group()], {
      layoutRules: { display: "flex" },
    });

    expect(command.isEnabled(contextOf([group(90)], ["inside"]))).toBe(true);
    expect(command.isEnabled(contextOf([group(90)], ["group"]))).toBe(true);
    expect(command.isEnabled(contextOf([row], ["inside"]))).toBe(true);
    expect(command.isEnabled(contextOf([row], ["group"]))).toBe(false);
  });
});
