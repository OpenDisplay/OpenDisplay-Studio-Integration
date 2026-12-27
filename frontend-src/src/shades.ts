import { hexFromRgb, rgbFromHex } from "./color-codes";
import { hasColors, PALETTE_SWATCHES } from "./palettes";
import type { PaletteId } from "./types";

export interface Shade {
  id: string;
  value: string;
  background: string;
}

/** The same four pixels as in native_colors.py, enlarged for the swatch. */
const mix = (id: string, first: string, second: string, share = 2): Shade => {
  const [red, green, blue] = rgbFromHex(first);
  const [otherRed, otherGreen, otherBlue] = rgbFromHex(second);
  const channel = (one: number, other: number) =>
    Math.round((one * share + other * (4 - share)) / 4);
  const value = hexFromRgb([
    channel(red, otherRed),
    channel(green, otherGreen),
    channel(blue, otherBlue),
  ]);
  // Clockwise from the top right, with the last quarter at the top left.
  let stops = `${second} 25%, ${first} 0 50%, ${second} 0 75%, ${first} 0`;
  if (share === 1) stops = `${second} 75%, ${first} 0`;
  if (share === 3) stops = `${first} 50%, ${second} 0 75%, ${first} 0`;
  return { id, value, background: `conic-gradient(${stops}) 0 0 / 4px 4px` };
};

export const shades = (palette: PaletteId): Shade[] => {
  const colors = PALETTE_SWATCHES[palette];
  if (!hasColors(palette) && colors.length > 2) return [];
  const { black, white, red, yellow, orange } = Object.fromEntries(
    colors.map(({ id, hex }) => [id, hex])
  );
  if (!black || !white) return [];
  const choices = [
    mix("light_gray", black, white, 1),
    mix("gray", black, white),
    mix("dark_gray", black, white, 3),
  ];
  for (const { id, hex } of colors) {
    if (hex === black || hex === white) continue;
    choices.push(mix(`light_${id}`, white, hex), mix(`dark_${id}`, black, hex));
  }
  if (red && yellow && !orange) choices.push(mix("orange", red, yellow));
  return choices;
};
