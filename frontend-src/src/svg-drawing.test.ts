import { describe, expect, it, vi } from "vitest";
import { strings } from "./strings";
import { german } from "./strings.de";
import { checkDrawing } from "./studio-api";
import {
  drawingFailure,
  drawingFrame,
  drawingText,
  drawnImage,
  ignoredTexts,
  readDrawing,
} from "./svg-drawing";
import type { DlimgPrimitive, HomeAssistant, PrimitiveItem } from "./types";

const LIMIT = 100_000;
const SVG = "<svg>ä</svg>";

describe("a pasted drawing", () => {
  it("is sent with what is left, but never when it is too long", async () => {
    const callWS = vi.fn(async () => ({}));
    const hass = { callWS } as unknown as HomeAssistant;

    await checkDrawing(hass, `\n${SVG} `, 5);
    const question = { type: "opendisplay_studio/check_drawing", left: 5 };
    expect(callWS).toHaveBeenCalledExactlyOnceWith({ ...question, text: SVG });

    // An umlaut has two bytes, and the backend counts those.
    const tooLong = "ä".repeat(LIMIT / 2 + 1);
    await expect(checkDrawing(hass, tooLong, 5)).rejects.toMatchObject({
      code: "drawing_too_long",
    });
    expect(callWS).toHaveBeenCalledOnce();
    expect(drawingText("ä".repeat(LIMIT / 2))).toHaveLength(LIMIT / 2);
  });

  it("can be a file, unless that is no text", async () => {
    expect(await readDrawing(new Blob([SVG]))).toBe(SVG);

    const problem = (content: BlobPart) =>
      readDrawing(new Blob([content])).catch((error: unknown) =>
        drawingFailure(error, 0)
      );
    const { no_text, too_long } = strings.svgDrawing.reasons;
    expect(await problem(new Uint8Array([0x89, 0x50, 0xff]))).toBe(no_text);
    expect(await problem("a".repeat(LIMIT + 1))).toBe(too_long);
  });
});

describe("what is told about a drawing", () => {
  it("is why it is refused", () => {
    const told = (code: string) =>
      drawingFailure({ code, message: "the reason" }, 12_900);

    expect(told("drawing_too_slow")).toContain("too long to draw");
    expect(told("drawing_too_deep")).toMatch(/repeats itself.*groups/);
    expect(told("image_too_large")).toContain("12 KB left");
    // A newer backend, and a failure that has no sentence.
    for (const code of ["drawing_new", "drawing_toString", "image_failed"]) {
      expect(told(code)).toBe("The drawing cannot be checked: the reason");
    }
  });

  it("names each thing that was left out", () => {
    const { text, other } = strings.svgDrawing.ignored;

    expect(ignoredTexts(["text", "new"])).toEqual([text, other]);
  });

  it("is there in German too", () => {
    const keys = (value: object = {}) => Object.keys(value);
    const { reasons, ignored } = strings.svgDrawing;

    expect(keys(german.svgDrawing?.reasons)).toEqual(keys(reasons));
    expect(keys(german.svgDrawing?.ignored)).toEqual(keys(ignored));
  });
});

describe("the frame of a new drawing", () => {
  it.each([
    ["a small one", { width: 2.5, height: 1.5 }, { width: 160, height: 96 }],
    ["a wide one", { width: 3000, height: 1000 }, { width: 160, height: 53 }],
    ["a high one", { width: 10, height: 20 }, { width: 60, height: 120 }],
    ["a line", { width: 1000, height: 1 }, { width: 160, height: 1 }],
  ])("has the proportions of %s", (_, drawing, frame) => {
    expect(drawingFrame(drawing, { width: 160, height: 120 })).toEqual(frame);
  });

  it("has its middle where it was dropped, and shows all of the drawing", () => {
    const primitive = { type: "dlimg", x: 20, y: 10, xsize: 160, ysize: 120 };
    const image = { id: "one", primitive } as PrimitiveItem;
    const size = { width: 10, height: 20 };
    const drawing = { ...size, url: "data:", picture: "", ignored: [] };

    const drawn = drawnImage(image, drawing, { x: 45, y: 100 })
      .primitive as DlimgPrimitive;

    const frame = { x: 15, y: 40, xsize: 60, ysize: 120 };
    const look = { url: "data:", resize_method: "contain" };
    expect(drawn).toEqual({ type: "dlimg", ...frame, ...look });
  });
});
