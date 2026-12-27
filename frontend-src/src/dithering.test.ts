import { describe, expect, it } from "vitest";
import {
  ditheringHelp,
  ditheringOf,
  offersShades,
  setDithering,
} from "./dithering";
import {
  containerItem,
  dashboardWith,
  primitiveDefinitions as primitives,
  primitiveItem,
  textItem,
  widgetItem,
} from "./test-support";
import { findItem } from "./tree";
import type {
  Display,
  DitheringChoice,
  DisplayDevice,
  StudioItem,
} from "./types";

type Setting = DitheringChoice | undefined;

const otherSize: DisplayDevice = {
  id: "wall",
  name: "Wall",
  width: 100,
  height: 100,
  rotation: 0,
  palette: "bw",
  colors: ["black", "white"],
  fullColorReason: null,
};

const photo = primitiveItem("dlimg", "photo");

const kinds: Array<[string, StudioItem]> = [
  ["photo", photo],
  ["text", textItem("text")],
  ["card", widgetItem("card")],
  ["box", containerItem("box", [])],
];

const stored = (item: StudioItem, before: Setting, choice: DitheringChoice) => {
  const dashboard = dashboardWith([{ ...item, dithering: before }]);
  setDithering({ dashboard, primitives }, item.id, choice);
  return findItem(dashboard.items, item.id)?.dithering;
};

describe("the dithering of an element", () => {
  it.each(kinds)("stores only what a %s does not start with", (id, item) => {
    const isPhoto = id === "photo";
    expect(
      ditheringOf(item, { dashboard: dashboardWith([item]), primitives })
    ).toBe(isPhoto ? "on" : "inherit");

    expect(stored(item, "off", "on")).toBe(isPhoto ? undefined : "on");
    expect(stored(item, "off", "inherit")).toBe(
      isPhoto ? "inherit" : undefined
    );
    expect(stored(item, undefined, "off")).toBe("off");
  });

  it.each<[string, Setting, Setting, Setting, boolean, string]>([
    ["text", undefined, undefined, undefined, true, "Off now: text"],
    ["text", undefined, undefined, undefined, false, "On now"],
    ["text", "on", undefined, undefined, true, "On now"],
    ["text", "on", "off", undefined, false, "Off now: text"],
    ["text", "on", undefined, "off", true, "Text, icons and lines stay solid"],
    ["photo", "off", "off", undefined, true, "Good for photos"],
    ["photo", undefined, "off", "inherit", false, "Off now: each point"],
    ["photo", undefined, undefined, "off", false, "Each point gets"],
  ])(
    "tells what it is for a %s (outer %s, inner %s, own %s, native %s)",
    (id, outer, inner, own, nativeColors, help) => {
      const item = { ...(id === "photo" ? photo : textItem(id)) };
      item.dithering = own;
      const inside = { ...containerItem("in", [item]), dithering: inner };
      const around = { ...containerItem("out", [inside]), dithering: outer };
      const dashboard = dashboardWith([around], { nativeColors });

      const scene = { dashboard, primitives, devices: [] };
      expect(ditheringHelp(item, scene)).toContain(help);
    }
  );

  it("offers shades only where Studio draws fixed dots", () => {
    const fill = primitiveItem("rectangle", "fill");
    const box = containerItem("box", [fill]);
    const scene = {
      dashboard: dashboardWith([box], { ditherMode: "none" }),
      primitives,
    };
    expect(offersShades(fill, scene)).toBe(true);
    expect(offersShades(fill, { ...scene, hasColorLibrary: false })).toBe(
      false
    );
    const linked = dashboardWith([box], { deviceId: "wall", palette: "bwr" });
    const device = { ...otherSize, width: 400, height: 300 };
    expect(
      offersShades(fill, { ...scene, dashboard: linked, devices: [device] })
    ).toBe(false);
    box.dithering = "on";
    expect(offersShades(fill, scene)).toBe(false);
    fill.dithering = "off";
    scene.dashboard.display.nativeColors = false;
    expect(offersShades(fill, scene)).toBe(false);
  });

  it("explains when Studio leaves the colors to OpenDisplay or keeps only shade dots", () => {
    const text = textItem("text");
    const helpFor = (display: Partial<Display>, hasColorLibrary = true) =>
      ditheringHelp(text, {
        dashboard: dashboardWith([text], { nativeColors: false, ...display }),
        primitives,
        devices: [otherSize],
        hasColorLibrary,
      });

    expect(helpFor({ ditherMode: "none" })).toContain("dithering is off");
    expect(helpFor({ deviceId: "wall" })).toContain("OpenDisplay resizes");
    expect(helpFor({}, false)).toContain("OpenDisplay from HACS");
  });
});
