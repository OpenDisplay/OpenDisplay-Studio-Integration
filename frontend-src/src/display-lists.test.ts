import { describe, expect, it } from "vitest";
import { listRows, shownText, turnEnd } from "./display-lists";
import { hangingRotation } from "./display-margins";
import { afterSendText } from "./display-pause";
import { nextMoment } from "./display-rules";
import {
  changesToKeep,
  isKeptWith,
  nextUpdateText,
  replacedDashboard,
  replacedInTurn,
} from "./display-schedules";
import type { Clock } from "./moment-text";
import { dashboardWith } from "./test-support";
import type { Dashboard, ListEntry, ScheduledDisplay } from "./types";

const dashboard = (
  id: string,
  values: Partial<Dashboard> = {},
  width = 800
): Dashboard => {
  const base = dashboardWith();
  const display = { ...base.display, deviceId: null, width, height: 480 };
  return {
    ...base,
    id,
    name: `The ${id}`,
    status: "ready",
    display,
    ...values,
  };
};
const ALL = [
  dashboard("weather"),
  dashboard("day"),
  dashboard("half", { status: "draft" }),
  dashboard("badge", {}, 296),
];
const LIST: ListEntry[] = [
  { id: "a", dashboardId: "weather", minutes: 30 },
  { id: "b", dashboardId: "day", minutes: 10 },
  { id: "c", dashboardId: "weather", minutes: null },
];
const TURN = { entryId: "a", endsAt: "2026-12-25T10:40:00Z" };
const displayWith = (
  values: Partial<ScheduledDisplay> = {},
  schedule: Partial<NonNullable<ScheduledDisplay["schedule"]>> = {}
): ScheduledDisplay => ({
  deviceId: "hall",
  name: "Hall",
  isLoaded: true,
  width: 800,
  height: 480,
  power: "battery",
  battery: null,
  schedule: {
    dashboardId: null,
    list: LIST,
    automatic: true,
    minimumMinutes: null,
    longestMinutes: null,
    quietHours: null,
    ...schedule,
  },
  dashboard: { id: "weather", name: "The weather", state: "ready" },
  turn: TURN,
  rules: [],
  defaults: { minimumMinutes: 15, longestMinutes: 60 },
  limits: {
    minimumMinutes: [1, 1440],
    longestMinutes: [5, 10_080],
    batteryMinutes: 15,
    hiddenShare: 0.5,
  },
  margins: { top: 0, right: 0, bottom: 0, left: 0 },
  pending: null,
  running: null,
  pause: null,
  ...values,
});
const CLOCK: Clock = {
  language: "en",
  locale: { language: "en", time_format: "24" },
  timeZone: "UTC",
  now: new Date("2026-12-25T10:00:00Z"),
};
const RULE = { kind: "rule", ruleId: "r", dashboardId: "day" } as const;

const now = (values: Partial<ScheduledDisplay> = {}): string[] =>
  listRows(displayWith(values), ALL)
    .filter(({ isNow }) => isNow)
    .map(({ id }) => id);

describe("the dashboards in turn", () => {
  it("mark only the entry whose turn it is, although its dashboard is there twice", () => {
    expect(now()).toEqual(["a"]);
    expect(now({ turn: { entryId: "c" } })).toEqual(["c"]);
    // Old news, while a change is saved.
    expect(now({ turn: { entryId: "gone" } })).toEqual([]);
  });

  it("mark none while a rule or a pause decides what is on the display", () => {
    expect(now({ running: RULE })).toEqual([]);
    expect(now({ pause: { until: null } })).toEqual([]);
  });

  it("say why one of them is passed over", () => {
    const list = ["weather", "half", "badge", "gone"].map((dashboardId) => ({
      id: dashboardId,
      dashboardId,
      minutes: 30,
    }));
    const rows = (width: number | null) =>
      listRows(displayWith({ width }, { list }), ALL).map(
        ({ label, canBeShown }) => [label, canBeShown]
      );
    expect(rows(800)).toEqual([
      ["The weather", true],
      ["The half (draft)", false],
      ["The badge (other size)", false],
      ["A deleted or broken dashboard", false],
    ]);
    // Nobody knows whether it fits a display that is out of reach.
    expect(rows(null)[2]).toEqual(["The badge", true]);
  });

  it("have a time only while the backend tells one that is not over", () => {
    expect(turnEnd(displayWith(), CLOCK)).toBe("10:40");
    expect(turnEnd(displayWith({ turn: { entryId: "a" } }), CLOCK)).toBe("");
    const isOver = { entryId: "a", endsAt: "2026-12-25T10:00:00Z" };
    expect(turnEnd(displayWith({ turn: isOver }), CLOCK)).toBe("");
    expect(nextMoment(displayWith(), CLOCK.now)).toBe(40 * 60_000);
  });

  it("are counted in the overview, with the one of now", () => {
    const shown = (values: Partial<ScheduledDisplay>) =>
      shownText(displayWith(values), ALL, CLOCK);
    expect(shown({})).toBe("The weather until 10:40 · 3 dashboards in turn");
    expect(shown({ turn: { entryId: "gone" } })).toBe("3 dashboards in turn");
    expect(shown({ running: RULE })).toBe("The day");
    expect(shown({ pause: { until: null }, lastDashboardId: "day" })).toBe(
      "The day"
    );
  });
});

describe("the next update of a list", () => {
  it("does not name the dashboard of now as another one", () => {
    const next = (dashboardId: string) =>
      nextUpdateText(
        displayWith({ pending: { reason: "retry", dashboardId } }),
        ALL,
        CLOCK
      );
    expect(next("weather")).not.toContain("is waiting");
    expect(next("day")).toContain("“The day” is waiting");
  });

  it("can also be the turn of another one", () => {
    expect(nextUpdateText(displayWith(), ALL, CLOCK)).toBe(
      "When something in the dashboard changes, or when it is the turn of another one. Longest interval: 1 hour."
    );
  });
});

describe("a dashboard that was sent or made while a list is in use", () => {
  it("never stops the list if it is one of it", () => {
    expect(changesToKeep(displayWith(), "day")).toEqual({ automatic: true });
    expect(replacedInTurn(displayWith(), "day")).toBe(0);
    expect(isKeptWith(displayWith(), "day")).toBe(true);
    expect(isKeptWith(displayWith({}, { automatic: false }), "day")).toBe(
      false
    );
  });

  it("takes the place of the whole list if it is another one, not of a usual one", () => {
    const changes = { dashboardId: "new", automatic: true };
    expect(changesToKeep(displayWith(), "new")).toEqual(changes);
    expect(replacedInTurn(displayWith(), "new")).toBe(3);
    expect(replacedDashboard(displayWith(), "new")).toBeUndefined();
    expect(isKeptWith(displayWith(), "new")).toBe(false);
  });

  it("does not count a list that is only kept beside a usual dashboard", () => {
    const display = displayWith(
      { turn: undefined },
      { dashboardId: "weather" }
    );
    expect(changesToKeep(display, "day").dashboardId).toBe("day");
    expect(isKeptWith(display, "day")).toBe(false);
    expect(replacedInTurn(display, "day")).toBe(0);
    expect(shownText(display, ALL, CLOCK)).toBe("The weather");
  });

  it("is followed by the list, without a promise which dashboard that will be", () => {
    const after = (sentId: string) =>
      afterSendText(displayWith(), sentId, true, ALL, CLOCK);
    expect(after("day")).toBe(
      "Hall shows several dashboards in turn. That goes on at the next update."
    );
    expect(after("weather")).toBeUndefined();
  });
});

it("a display with a list hangs like the dashboard whose turn it is", () => {
  const turned = dashboard("weather");
  turned.display.rotation = 90;
  expect(hangingRotation(displayWith(), [dashboard("day"), turned])).toBe(90);
});
