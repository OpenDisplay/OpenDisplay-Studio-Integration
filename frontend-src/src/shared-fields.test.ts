import { describe, expect, it } from "vitest";
import { setSharedField } from "./dashboard-ops";
import { sharedSettings, type SharedField } from "./shared-fields";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions,
  primitiveItem,
  textItem,
  widgetDefinition,
  widgetItem,
} from "./test-support";
import { findItem } from "./tree";
import type { Dashboard, StudioItem, WidgetItem } from "./types";
import { optionDefaults } from "./widget-fields";

const inklet = (
  type: string,
  options: WidgetItem["widget"]["options"] = {}
): WidgetItem => {
  const definition = widgetDefinition(type);
  const { version } = definition;
  return {
    ...widgetItem(type),
    widget: {
      type,
      version,
      sources: {},
      options: { ...optionDefaults(definition), ...options },
    },
  };
};

const settingsOf = (dashboard: Dashboard) =>
  sharedSettings(
    {
      dashboard,
      primitives: primitiveDefinitions,
      definitionOf: ({ type }) => widgetDefinition(type),
    },
    dashboard.items.map(({ id }) => id)
  );

const keysOf = (...items: StudioItem[]): string[] =>
  settingsOf(dashboardWith(items)).fields.map(({ field }) => field.key);

const fieldOf = (dashboard: Dashboard, key: string): SharedField => {
  const found = settingsOf(dashboard).fields.find(
    ({ field }) => field.key === key
  );
  if (!found) throw new Error(`${key} is not shared`);
  return found;
};

/** What an element stores under a key. */
const stored = (dashboard: Dashboard, id: string, key: string): unknown => {
  const item = findItem(dashboard.items, id);
  if (item?.kind === "widget") return item.widget.options[key];
  const values: Record<string, unknown> =
    item?.kind === "primitive" ? { ...item.primitive } : {};
  return values[key];
};

describe("which settings are shared", () => {
  it("goes by the meaning of a field, whatever its key is", () => {
    const icon = primitiveItem("icon", "icon");
    const line = primitiveItem("line", "line");
    const box = primitiveItem("rectangle", "box");

    // `color` of a text is `fill` of an icon. Its text and its size are not offered.
    expect(keysOf(textItem(), icon)).toEqual([
      "color",
      "stroke_width",
      "stroke_fill",
    ]);
    expect(keysOf(inklet("clock"), textItem(), icon)).toEqual(["color"]);
    expect(keysOf(primitiveItem("progress_bar", "bar"), textItem())).toEqual([
      "font",
    ]);
    expect(keysOf(inklet("clock"), primitiveItem("qrcode", "code"))).toEqual([
      "color",
      "background",
    ]);
    const bar = primitiveItem("progress_bar", "bar", {
      show_percentage: false,
    });
    const sharedFill = () =>
      fieldOf(dashboardWith([box, bar]), "fill").offersShades;
    expect(sharedFill()).toBe(true);
    bar.expressions = { show_percentage: "{{ true }}" };
    expect(sharedFill()).toBe(false);
    bar.expressions = { fill: "{{ color }}" };
    bar.dithering = "on";
    expect(sharedFill()).toBe(true);
    delete bar.expressions;
    expect(sharedFill()).toBe(false);
    bar.locked = true;
    expect(sharedFill()).toBe(true);

    // The spacing of its icons is not that of the lines of a text.
    const icons = primitiveItem("icon_sequence", "icons");
    expect(keysOf(textItem(), icons)).toEqual([
      "color",
      "stroke_width",
      "stroke_fill",
    ]);
    // The inside of a box is no color of a line, and its outline is no line.
    expect(keysOf(box, line)).toEqual([]);
    expect(keysOf(textItem(), containerItem())).toEqual([]);
    expect(keysOf(textItem())).toEqual([]);
  });

  it("takes options of Inklets of another type only with the same name and choices", () => {
    const shared = keysOf(inklet("agenda"), inklet("status-strip"));

    expect(shared).toEqual(
      expect.arrayContaining([
        "showFrame",
        "cornerRadius",
        "color",
        "background",
        "font",
      ])
    );
    // "Show time" of one is "Show the time of the last update" of the other.
    expect(shared).not.toContain("showTime");
    expect(keysOf(inklet("battery"), inklet("gauge"))).not.toContain("style");
    // The battery of the home, and that of the display.
    expect(
      keysOf(inklet("energy-overview"), inklet("status-strip"))
    ).not.toContain("showBattery");
  });

  it("leaves out an option that one of the Inklets does not show now", () => {
    const words = inklet("sensor-card", { coloredStates: "none" });
    const colored = inklet("sensor-card", { coloredStates: "1" });

    expect(keysOf(colored, { ...colored, id: "second" })).toContain(
      "stateColor1"
    );
    expect(keysOf(colored, { ...words, id: "second" })).not.toContain(
      "stateColor1"
    );
  });

  it("keeps a number within the limits of all", () => {
    const grid = primitiveItem("debug_grid", "grid");
    const dashboard = dashboardWith([primitiveItem("line", "line"), grid]);

    // Up to 256 for a line, and 64 for the grid.
    expect(fieldOf(dashboard, "dash_length").field).toMatchObject({
      min: 1,
      max: 64,
    });
  });
});

describe("a setting that is changed for all", () => {
  it("is mixed until then, and keeps what is locked, templates and rules", () => {
    const colored = (id: string, color: string): StudioItem => {
      const item = textItem(id);
      return { ...item, primitive: { ...item.primitive, color } } as StudioItem;
    };
    const dashboard = dashboardWith([
      colored("free", "black"),
      primitiveItem("icon", "icon", { fill: "white" }),
      { ...colored("locked", "white"), locked: true },
      { ...colored("template", "black"), expressions: { color: "{{ 1 }}" } },
      {
        ...colored("rules", "black"),
        bindings: {
          color: {
            kind: "rules",
            entity: "sensor.a",
            rules: [{ is: "above", value: 25, color: "white" }],
          },
        },
      },
    ]);

    expect(settingsOf(dashboard).lockedCount).toBe(1);
    const before = fieldOf(dashboard, "color");
    expect(before).toMatchObject({
      isMixed: true,
      value: undefined,
      drivenCount: 2,
    });

    const driven = structuredClone(dashboard.items.slice(3));
    setSharedField(dashboard, before.targets, "red", primitiveDefinitions);
    expect(dashboard.items.slice(3)).toEqual(driven);

    const colors = ["free", "locked", "template", "rules"].map((id) =>
      stored(dashboard, id, "color")
    );
    expect(colors).toEqual(["red", "white", "black", "black"]);
    expect(stored(dashboard, "icon", "fill")).toBe("red");
    // The others still differ from what the free ones have in common now.
    expect(fieldOf(dashboard, "color")).toMatchObject({
      isMixed: true,
      value: "red",
    });
    // Also without a locked one, and if a driven one has the same color below its rule.
    const [free, , , , rules] = dashboard.items;
    setSharedField(
      dashboard,
      [{ itemId: "free", key: "color", ownDefault: "black" }],
      "black",
      primitiveDefinitions
    );
    expect(fieldOf(dashboardWith([free, rules]), "color")).toMatchObject({
      isMixed: true,
      value: "black",
    });
  });

  it.each([
    // Two Inklets whose defaults differ, and two shapes.
    [inklet("gauge", { max: 70 }), inklet("thermometer", { max: 70 }), "max"],
    [
      primitiveItem("line", "line", { dash_length: 9 }),
      primitiveItem("debug_grid", "grid", { dash_length: 9 }),
      "dash_length",
    ],
  ])("goes back to the default of each element", (first, second, key) => {
    const defaults = { gauge: 100, thermometer: 40, line: 5, grid: 2 };
    for (const items of [
      [first, second],
      [second, first],
    ]) {
      const dashboard = structuredClone(dashboardWith(items));
      const { field, targets } = fieldOf(dashboard, key);
      // What the control says when it is emptied.
      setSharedField(dashboard, targets, field.default, primitiveDefinitions);

      for (const { id } of items) {
        expect(defaults).toMatchObject({ [id]: stored(dashboard, id, key) });
      }
    }
  });
});
