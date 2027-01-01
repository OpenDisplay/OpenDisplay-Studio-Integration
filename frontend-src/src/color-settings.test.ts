import { describe, expect, it } from "vitest";
import { fullColorText, type ColorSituation } from "./color-settings";
import { dashboardFormData, dashboardFromForm } from "./dashboards";
import { strings } from "./strings";
import { dashboardWith } from "./test-support";

const { fullColor } = strings.colorSettings;

describe("the colors of a dashboard", () => {
  it("says one reason for full color", () => {
    const said = (situation: Partial<ColorSituation>) =>
      fullColorText({ hasColorLibrary: true, isResized: true, ...situation });

    expect(
      said({ hasColorLibrary: false, displayReason: "display_mode" })
    ).toBe(fullColor.noLibrary);
    expect(said({ displayReason: "display_mode" })).toBe(
      fullColor.ofDisplay.display_mode
    );
    expect(said({ displayReason: "unknown_colors" })).toBe(
      fullColor.ofDisplay.unknown_colors
    );
    expect(said({ displayReason: null })).toBe(fullColor.otherSize);
    expect(said({ isResized: false })).toBeUndefined();
    // Nothing is claimed while Studio could not ask.
    expect(
      said({ hasColorLibrary: undefined, isResized: false })
    ).toBeUndefined();
  });

  it("keeps a switch that was written as on", () => {
    const written = dashboardWith([], { nativeColors: true });

    const renamed = dashboardFromForm(written, { name: "Other" });

    expect(renamed.display.nativeColors).toBe(true);
  });

  it("turning it on again removes the key", () => {
    const before = dashboardWith([], { ditherMode: "atkinson" });
    expect(dashboardFormData(before).nativeColors).toBe(true);

    const off = dashboardFromForm(before, { nativeColors: false });
    expect(off.display.nativeColors).toBe(false);
    const renamed = dashboardFromForm(off, { name: "Other" });
    expect(renamed.display.nativeColors).toBe(false);

    const on = dashboardFromForm(off, { nativeColors: true });
    expect(JSON.stringify(on)).toBe(JSON.stringify(before));
  });
});
