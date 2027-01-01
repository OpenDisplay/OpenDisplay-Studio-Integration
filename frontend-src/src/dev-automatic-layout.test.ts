import { describe, expect, it } from "vitest";
import lines from "../../tests/fixtures/full_lines.json";
import {
  mockAutomaticFrames,
  mockFreedContainer,
} from "./dev-automatic-layout";
import { itemBounds } from "./geometry";
import { containerItem, primitiveItem } from "./test-support";
import type { ContainerItem } from "./types";

/** The engine says how long the elements are (`tests/test_full_lines.py`). */
describe("the stand-in for the layout engine", () => {
  it.each(lines)("has the lengths of the engine: $name", (line) => {
    const container = line.container as unknown as ContainerItem;
    const frames = mockAutomaticFrames(container, container, itemBounds);
    const isRow = line.name.startsWith("row");
    const along = Object.entries(frames).map(([id, frame]) => [
      id,
      isRow ? [frame.x, frame.width] : [frame.y, frame.height],
    ]);
    const expected = Object.entries(line.frames).map(
      ([id, [x, y, width, height]]) => [id, isRow ? [x, width] : [y, height]]
    );
    expect(along).toEqual(expected);
  });

  it("keeps what is beside a template of a text with a box", () => {
    const text = primitiveItem("text", "text", {
      ...{ x: 0, y: 0, anchor: "mt" },
      ...{ max_width: 101, fit_height: 41 },
    });
    text.expressions = { max_width: "{{ 120 }}" };
    const bounds = {
      box: { x: 10, y: 10, width: 200, height: 90 },
      text: { x: 20, y: 30, width: 80, height: 30 },
    };
    // The template makes it wider than its frame.
    const { container, changed } = mockFreedContainer(
      containerItem("box", [text]),
      bounds,
      () => ({ width: 120, height: 30 })
    );
    expect(container.children[0]).toMatchObject({
      primitive: { x: 50, y: 20, max_width: 101, fit_height: 30 },
    });
    expect(changed).toEqual(["text"]);
  });
});
