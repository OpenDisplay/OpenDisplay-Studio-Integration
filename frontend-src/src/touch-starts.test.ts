import { describe, expect, it } from "vitest";
import { buttonTrigger } from "./rule-triggers";
import { dashboardWith, textItem } from "./test-support";
import { areaStarts, missingAreas } from "./touch-starts";
import type { Dashboard, ScheduledDisplay } from "./types";

const TOUCH = "event.hall_touch";
const { width, height } = dashboardWith().display;
const HALL = {
  deviceId: "hall",
  width,
  height,
  touchEntityId: TOUCH,
} as ScheduledDisplay;

const named = (name: string, ...areas: string[]): Dashboard => ({
  ...dashboardWith(
    areas.map((area, index) => ({
      ...textItem(`text-${index}`),
      touch: { name: area },
    }))
  ),
  name,
});
const small = named("Badge", "Door");
small.display = { ...small.display, deviceId: "kitchen", width: 296 };
const ALL = [named("Hall", "Lamp", "Lamp"), named("Night", "Lamp", "Off")];

const tap = (name: string) =>
  buttonTrigger({ entityId: TOUCH, pressType: name });

describe("the touch areas that can start a rule", () => {
  it("are those of the dashboards that fit, each once with all of these", () => {
    expect(areaStarts(HALL, [...ALL, small])).toEqual([
      { entityId: TOUCH, name: "Lamp (Hall, Night)", pressType: "Lamp" },
      { entityId: TOUCH, name: "Off (Night)", pressType: "Off" },
    ]);
    expect(areaStarts({ ...HALL, touchEntityId: undefined }, ALL)).toEqual([]);
  });

  it("are missed if no dashboard has them, but no swipe and nothing of others", () => {
    const missing = (display: ScheduledDisplay, ...names: string[]) =>
      missingAreas([...names.map(tap), { trigger: "sun" }], display, ALL);

    expect(missing(HALL, "Lamp", "swipe_left")).toBe("");
    expect(missing(HALL, "Door", "Door")).toBe(
      "No dashboard for this display has a touch area “Door”."
    );
    const door = (enabled: boolean) =>
      missingAreas([{ ...tap("Door"), enabled }], HALL, ALL);
    expect(door(true)).toContain("“Door”");
    expect(door(false)).toBe("");
    expect(missing({ ...HALL, width: null }, "Door")).toBe("");
    expect(missing({ ...HALL, touchEntityId: "event.other" }, "Door")).toBe("");
  });
});
