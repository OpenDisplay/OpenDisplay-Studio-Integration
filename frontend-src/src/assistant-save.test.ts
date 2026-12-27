import { describe, expect, it } from "vitest";
import { affectedDisplays, assistantSave } from "./assistant-save";
import { NO_SCHEDULE } from "./display-schedules";
import { strings } from "./strings";
import type {
  DisplayRule,
  HomeAssistant,
  ScheduledDisplay,
  StoredRule,
} from "./types";

const RULE: DisplayRule = {
  id: "laundry",
  name: "Laundry",
  enabled: true,
  triggers: [],
  show: { dashboardId: "kitchen" },
  forMinutes: 10,
  until: null,
  urgent: false,
};
const DAMAGED: StoredRule = { id: "d", name: null, problem: "invalid_rule" };
const LIST = [{ id: "first", dashboardId: "kitchen", minutes: 10 }];

const display = (
  name: string,
  schedule: Partial<typeof NO_SCHEDULE>,
  ...rules: StoredRule[]
): ScheduledDisplay =>
  ({
    name,
    schedule: { ...NO_SCHEDULE, ...schedule },
    rules,
  }) as ScheduledDisplay;

describe("the displays that a save changes", () => {
  it("are named with each reason, and the others are left out", () => {
    const usual = { dashboardId: "kitchen" };
    const other = { dashboardId: "weather", list: LIST };
    const displays = [
      display("Hall", usual, RULE),
      display("Office", { list: LIST }),
      display("Cellar", other, DAMAGED, { ...RULE, enabled: false }),
    ];

    expect(affectedDisplays(displays, "kitchen")).toEqual([
      "Hall (usual dashboard, rule “Laundry”)",
      "Office (in the list)",
    ]);
  });

  it("can be unknown, and then the question says so", async () => {
    const connection = { subscribeMessage: () => Promise.reject(new Error()) };
    const hass = { connection } as unknown as HomeAssistant;

    expect(await assistantSave(hass, "kitchen")).toEqual({
      body: strings.assistantSave.unknown,
      names: [],
    });
  });
});
