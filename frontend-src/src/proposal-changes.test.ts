import { describe, expect, it } from "vitest";
import { changeTexts, failedNote } from "./proposal-changes";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions,
  textItem,
  widgetDefinitions,
  widgetItem,
} from "./test-support";
import type { ProposalChange, ProposalReview, StudioItem } from "./types";

const definitions = {
  widgets: widgetDefinitions,
  primitives: primitiveDefinitions,
};

const review = (
  changes: ProposalChange[],
  failed: ProposalReview["failed"] = []
): ProposalReview => {
  const items: StudioItem[] = [
    textItem("text"),
    widgetItem("card"),
    containerItem("box", []),
  ];
  return {
    revision: 1,
    note: "",
    savedAt: null,
    canApply: true,
    before: dashboardWith(items),
    dashboard: dashboardWith(items),
    changes,
    failed,
  };
};

const texts = (...changes: ProposalChange[]): string[] =>
  changeTexts(review(changes), definitions);

const setting = (
  id: string,
  way: string,
  values: { before?: unknown; after?: unknown }
): string | undefined =>
  texts({
    code: "changed",
    id,
    name: "Hall",
    field: way.split("."),
    ...values,
  })[0];

describe("changeTexts", () => {
  it("tells what happened to an element", () => {
    const element = { id: "a", name: "Clock" };

    expect(
      texts(
        { code: "added", ...element },
        { code: "removed", ...element },
        { code: "reordered", ...element },
        { code: "moved", ...element, before: "Box", after: null },
        { code: "moved", ...element, before: "Box", after: "Box" }
      )
    ).toEqual([
      "Added: “Clock”",
      "Removed: “Clock”",
      "“Clock”, new place in the order",
      "“Clock”, Container: none (before: “Box”)",
      "“Clock”, moved to another container named “Box”",
    ]);
  });

  it("shows where two long texts differ", () => {
    const long = "x".repeat(4000);
    const values = { before: `${long}A`, after: `${long}B` };

    expect(setting("text", "primitive.value", values)).toBe(
      `“Hall”, Text: “${long}B” (before: “${long}A”)`
    );
  });

  it.each([
    ["text", "primitive.color", "Color"],
    ["text", "expressions.value", "Text (template)"],
    ["text", "expressions.visible", "Visible (template)"],
    ["card", "widget.options.showName", "Show name"],
    ["card", "widget.sources.entities", "Entity"],
    ["card", "frame.x", "X"],
    ["card", "layout.padding", "Inner padding"],
    ["box", "width", "Width"],
    ["box", "background.width", "Outline width"],
    ["box", "locked", "Locked"],
    ["box", "dithering", "Dithering"],
    // Nothing is left out only because nobody named it.
    ["card", "widget.options.extra.deep", "widget.options.extra.deep"],
  ])("calls %s %s “%s”", (id, way, label) => {
    expect(setting(id, way, { before: 1, after: 2 })).toBe(
      `“Hall”, ${label}: 2 (before: 1)`
    );
  });

  it.each([
    [{ before: "black", after: "red" }, "“red” (before: “black”)"],
    [{ before: "", after: "a\u200bb" }, "“a\\u{200b}b” (before: “”)"],
    [{ before: false, after: true }, "yes (before: no)"],
    [{ after: 0 }, "0 (before: not set)"],
    [{ before: 1.5, after: null }, "not set (before: 1.5)"],
    [{ before: null, after: { fill: "red" } }, "changed"],
    [{ before: [1] }, "changed"],
  ])("writes the values %j", (values, text) => {
    expect(setting("text", "primitive.color", values)).toBe(
      `“Hall”, Color: ${text}`
    );
  });

  it("names no element for a setting of the dashboard", () => {
    expect(
      texts(
        { code: "changed", field: ["timeFormat"], after: "24" },
        { code: "changed", field: ["display", "background"], after: "red" }
      )
    ).toEqual([
      "Time format: “24” (before: not set)",
      "Background: “red” (before: not set)",
    ]);
  });

  it("lists a hundred and says how many more there are", () => {
    const added: ProposalChange = { code: "added", id: "a", name: "Clock" };
    const listed = texts(...Array.from({ length: 112 }, () => added));

    expect(listed).toHaveLength(101);
    expect(listed.at(-1)).toBe("and 12 more");
  });
});

describe("failedNote", () => {
  it("names each element once, and the dashboard", () => {
    const note = failedNote(
      review(
        [],
        [
          { operation: "set", name: "Clock" },
          { operation: "remove", name: "Clock" },
          { operation: "dashboard", name: null },
        ]
      )
    );

    expect(note?.names).toEqual(["Clock", "Dashboard"]);
    expect(failedNote(review([]))).toBeUndefined();
  });
});
