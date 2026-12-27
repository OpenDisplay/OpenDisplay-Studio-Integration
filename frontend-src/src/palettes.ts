import { parse } from "yaml";
import { strings } from "./strings";
import type { PaletteId } from "./types";

/**
 * The OpenDisplay palettes, read from the backend's `palettes.json`, the one file that
 * lists them. A color has an `id` to name it, a `value` a dashboard stores (what the
 * renderer resolves) and a `hex` to draw. The panel imports the file when it is built.
 */
export interface PaletteColor {
  id: string;
  value: string;
  hex: string;
}

interface PaletteData {
  schemes: string[];
  accent: string;
  colors: PaletteColor[];
}

const files = import.meta.glob(
  "../../custom_components/opendisplay_studio/palettes.json",
  { query: "?raw", import: "default", eager: true }
);

// JSON is YAML, so the YAML parser the panel already ships reads it.
const data = Object.values(files).map((text) =>
  parse(String(text))
)[0] as Record<PaletteId, PaletteData>;

export const PALETTE_IDS = Object.keys(data) as PaletteId[];

export const PALETTE_LABELS: Record<PaletteId, string> = strings.palettes;

/** The values a dashboard stores for the colors of each palette. */
export const PALETTE_COLORS: Record<PaletteId, string[]> = Object.fromEntries(
  PALETTE_IDS.map((id) => [id, data[id].colors.map((color) => color.value)])
) as Record<PaletteId, string[]>;

/** The palette that has exactly these colors, if there is one. */
export const paletteOf = (colors: string[]): PaletteId | undefined =>
  PALETTE_IDS.find((id) => PALETTE_COLORS[id].join() === colors.join());

export const PALETTE_SWATCHES: Record<PaletteId, PaletteColor[]> =
  Object.fromEntries(PALETTE_IDS.map((id) => [id, data[id].colors])) as Record<
    PaletteId,
    PaletteColor[]
  >;

/** Whether a display has more than black, white and grays. */
export const hasColors = (palette: PaletteId): boolean =>
  data[palette].colors.some(({ hex }) => !/^#(..)\1\1$/.test(hex));

/** The OpenDisplay color schemes a palette is used for. */
export const paletteSchemes = (palette: PaletteId): string[] =>
  data[palette].schemes;

export const ACCENT = "accent";

/** A stored value, looked for in the palette it comes from and then in every other. */
const sourceColor = (
  value: string,
  palette?: string | null
): PaletteColor | undefined =>
  [...PALETTE_IDS]
    .sort((a, b) => Number(b === palette) - Number(a === palette))
    .flatMap((id) => data[id].colors)
    .find((color) => color.value === value || color.id === value);

const PALETTE_VALUES = new Set(Object.values(PALETTE_COLORS).flat());

/** Whether it is a color with a value of its own, whichever display has it. */
export const isPaletteColor = (value: string): boolean =>
  PALETTE_VALUES.has(value);

/** Whether it is a code such as `#12ab34`, which a dashboard can store for any color. */
export const isColorCode = (value: string): boolean =>
  /^#[\da-f]{6}$/.test(value);

/** Whether a dashboard can store it as a color, apart from the accent. */
export const isStorableColor = (value: string): boolean =>
  isPaletteColor(value) || isColorCode(value);

/** What a dashboard stores for a code: the value of a palette where one has that color. */
export const storedColor = (code: string): string =>
  PALETTE_IDS.flatMap((id) => data[id].colors).find(({ hex }) => hex === code)
    ?.value ?? code;

/** The color to draw for a stored value, whichever palette has it, or `undefined`. */
export const sourceColorHex = (value: string): string | undefined =>
  sourceColor(value)?.hex ?? (value.startsWith("#") ? value : undefined);

/** The color to draw for a stored value on a display, or `undefined` if it is not one. */
export const colorHex = (
  value: string,
  palette: PaletteId
): string | undefined => {
  const wanted = value === ACCENT ? data[palette].accent : value;
  return data[palette].colors.find(
    (color) => color.value === wanted || color.id === wanted
  )?.hex;
};

/** The color to draw for a stored value that a display lacks, or `undefined` if it has it. */
export const lackingColorHex = (
  value: string,
  palette: PaletteId
): string | undefined =>
  colorHex(value, palette) ? undefined : sourceColorHex(value);

/**
 * The first color of a display that nothing in `used` has: one of `preferred` if it can, else
 * any other, and with all of them in use the first one.
 */
export const unusedColor = (
  palette: PaletteId,
  preferred: string[],
  used: unknown[]
): string => {
  const available = PALETTE_COLORS[palette];
  const taken = used.map((color) => colorHex(String(color), palette));
  const isFree = (color: string): boolean =>
    available.includes(color) && !taken.includes(colorHex(color, palette));
  return [...preferred, ...available].find(isFree) ?? available[0] ?? "black";
};

/** What to call a color: `Red`, `Gray 3`. */
export const colorLabel = (id: string): string => {
  if (id === ACCENT) return strings.colors.accent;
  const gray = /^gray(\d+)$/.exec(id);
  if (gray) return strings.colors.gray(Number(gray[1]));
  return strings.colors.names[id as keyof typeof strings.colors.names] ?? id;
};

/**
 * What to call a stored value; the same gray has another level in another palette, so
 * `palette` is the one it comes from.
 */
export const sourceColorLabel = (
  value: string,
  palette?: string | null
): string => colorLabel(sourceColor(value, palette)?.id ?? value);

/** What to call a color that a display lacks: a gray by its code, as others have its name. */
export const lackingColorLabel = (value: string): string =>
  sourceColor(value)?.id.startsWith("gray") ? value : sourceColorLabel(value);
