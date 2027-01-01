import { describe, expect, it } from "vitest";
import {
  colorHex,
  colorLabel,
  hasColors,
  lackingColorLabel,
  sourceColorLabel,
  PALETTE_COLORS,
  PALETTE_IDS,
  PALETTE_SWATCHES,
  paletteSchemes,
} from "./palettes";
import { shades } from "./shades";

describe("the palettes", () => {
  it("offers the fill codes drawn in tests/colors/test_missing_colors.py", () => {
    const gray = ["#bfbfbf", "#808080", "#404040"];
    const red = ["#ff8080", "#800000"];
    const yellow = ["#ffff80", "#808000"];
    const six = [
      ...gray,
      ...red,
      ...yellow,
      "#8080ff",
      "#000080",
      "#80ff80",
      "#008000",
    ];
    const codes = PALETTE_IDS.map((id) => [
      id,
      shades(id).map(({ value }) => value),
    ]);
    expect(Object.fromEntries(codes)).toEqual({
      bw: gray,
      bwr: [...gray, ...red],
      bwy: [...gray, ...yellow],
      bwry: [...gray, ...red, ...yellow, "#ff8000"],
      spectra6: [...six, "#ff8000"],
      seven_color: [...six, "#ffc080", "#804000"],
      grayscale4: [],
      grayscale16: [],
    });
  });

  it("are those of OpenDisplay, by color scheme", () => {
    const schemes = PALETTE_IDS.flatMap((palette) => paletteSchemes(palette));

    expect(schemes.sort()).toEqual([
      "BWGBRY",
      "BWGBRY_SPLIT",
      "BWR",
      "BWRY",
      "BWY",
      "GRAYSCALE_16",
      "GRAYSCALE_4",
      "MONO",
      "SEVEN_COLOR",
    ]);
  });

  it("have colors, except those of black, white and grays", () => {
    const withoutColors = PALETTE_IDS.filter((palette) => !hasColors(palette));

    expect(withoutColors).toEqual(["bw", "grayscale4", "grayscale16"]);
  });

  it("have as many colors as their scheme says", () => {
    const sizes = Object.fromEntries(
      PALETTE_IDS.map((id) => [id, PALETTE_COLORS[id].length])
    );

    expect(sizes).toEqual({
      bw: 2,
      bwr: 3,
      bwy: 3,
      bwry: 4,
      spectra6: 6,
      seven_color: 7,
      grayscale4: 4,
      grayscale16: 16,
    });
  });

  it("give every color a hex to draw and a name to show", () => {
    for (const palette of PALETTE_IDS) {
      for (const color of PALETTE_SWATCHES[palette]) {
        expect(color.hex, `${palette} ${color.id}`).toMatch(/^#[0-9a-f]{6}$/);
        expect(colorLabel(color.id), color.id).not.toBe(color.id);
      }
    }
  });

  it("draw the accent as the color the palette uses for it", () => {
    expect(colorHex("accent", "bwr")).toBe("#ff0000");
    expect(colorHex("accent", "bwy")).toBe("#ffff00");
    expect(colorHex("accent", "grayscale4")).toBe("#000000");
  });

  it("draw a stored value by its hex, and nothing for what the palette lacks", () => {
    expect(colorHex("red", "bwr")).toBe("#ff0000");
    expect(colorHex("#555555", "grayscale4")).toBe("#555555");
    expect(colorHex("red", "bw")).toBeUndefined();
  });

  it("name a stored gray by its level in the palette it comes from", () => {
    expect(sourceColorLabel("#555555", "grayscale4")).toBe("Gray 1");
    expect(sourceColorLabel("#555555", "grayscale16")).toBe("Gray 5");
    expect(sourceColorLabel("#ff8000", null)).toBe("Orange");
    expect(sourceColorLabel("red", "bw")).toBe("Red");
    expect(sourceColorLabel("#123456", "bw")).toBe("#123456");
  });

  it("name a gray that the display lacks by its code", () => {
    expect(lackingColorLabel("#111111")).toBe("#111111");
    expect(lackingColorLabel("red")).toBe("Red");
    expect(lackingColorLabel("#ff8000")).toBe("Orange");
  });

  it("name the grays by level", () => {
    expect(colorLabel("gray3")).toBe("Gray 3");
    expect(colorLabel("accent")).toBe("Accent");
  });
});
