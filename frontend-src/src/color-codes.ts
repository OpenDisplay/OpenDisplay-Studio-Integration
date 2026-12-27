/** The red, green and blue of a color, as Home Assistant's color field has them. */
export type Rgb = [number, number, number];

export const hexFromRgb = (color: Rgb): string =>
  `#${color.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

export const rgbFromHex = (hex: string): Rgb => {
  const code = Number.parseInt(hex.slice(1), 16);
  return [code >> 16, (code >> 8) & 255, code & 255];
};
