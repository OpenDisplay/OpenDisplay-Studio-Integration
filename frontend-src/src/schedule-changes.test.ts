import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_SCHEDULE } from "./display-schedules";
import { ScheduleChanges } from "./schedule-changes";
import type { HomeAssistant, ScheduledDisplay, SentListEntry } from "./types";

const DISPLAY: ScheduledDisplay = {
  deviceId: "hall",
  name: "Hall",
  isLoaded: true,
  width: 800,
  height: 480,
  power: "battery",
  battery: null,
  schedule: null,
  dashboard: null,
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
};

interface Command {
  message: Record<string, unknown>;
  answer: () => void;
  fail: (reason: unknown) => void;
}

let commands: Command[];
let hass: HomeAssistant;
let changes: ScheduleChanges;

beforeEach(() => {
  commands = [];
  hass = {
    language: "en",
    connection: {} as HomeAssistant["connection"],
    callWS: <T>(message: Record<string, unknown>) =>
      new Promise<T>((resolve, reject) => {
        commands.push({
          message,
          answer: () => resolve(undefined as T),
          fail: reject,
        });
      }),
  };
  changes = new ScheduleChanges(vi.fn());
});

describe("the changes of a schedule", () => {
  it("are shown at once, until the backend has answered", async () => {
    const sending = changes.send(hass, DISPLAY, { minimumMinutes: 30 });

    expect(changes.applyTo(DISPLAY).schedule?.minimumMinutes).toBe(30);
    commands[0].answer();
    await sending;
    expect(changes.applyTo(DISPLAY)).toBe(DISPLAY);
  });

  it("build on those that are still on their way", async () => {
    const first = changes.send(hass, DISPLAY, { dashboardId: "weather" });
    const second = changes.send(hass, DISPLAY, { longestMinutes: 30 });
    const third = changes.send(hass, DISPLAY, { minimumMinutes: 45 });

    expect(changes.applyTo(DISPLAY).schedule).toEqual({
      dashboardId: "weather",
      automatic: true,
      minimumMinutes: 45,
      longestMinutes: 45,
      quietHours: null,
    });
    // The answers can come in any order.
    commands[1].answer();
    await second;
    expect(changes.applyTo(DISPLAY).schedule).toMatchObject({
      dashboardId: "weather",
      minimumMinutes: 45,
    });
    commands[2].answer();
    commands[0].answer();
    await Promise.all([first, third]);
  });

  it("go back when they are refused, with the reason for this display alone", async () => {
    const sending = changes.send(hass, DISPLAY, { dashboardId: "weather" });
    commands[0].fail({ code: "dashboard_draft", message: "no" });
    await sending;

    expect(changes.applyTo(DISPLAY)).toBe(DISPLAY);
    expect(changes.failureOf("hall")).toContain("draft");
    expect(changes.failureOf("kitchen")).toBe("");
    void changes.send(hass, DISPLAY, { minimumMinutes: 30 });
    expect(changes.failureOf("hall")).toBe("");
  });

  it("keep the first of two quick ones for settings that are damaged", () => {
    const damaged = { ...DISPLAY, error: "Hall: longestMinutes" };
    void changes.send(hass, damaged, { dashboardId: "weather" });
    void changes.send(hass, damaged, { minimumMinutes: 30 });

    expect(commands.map(({ message }) => message)).toEqual([
      expect.objectContaining({ dashboardId: "weather", automatic: true }),
      {
        type: "opendisplay_studio/set_display_schedule",
        device_id: "hall",
        minimumMinutes: 30,
      },
    ]);
    const shown = changes.applyTo(damaged);
    expect(shown.error).toBeUndefined();
    expect(shown.schedule).toMatchObject({
      dashboardId: "weather",
      minimumMinutes: 30,
    });
  });

  it("are doubted without an answer until the backend tells them", async () => {
    const quietHours = { from: "22:00", to: "06:00" };
    const sending = changes.send(hass, DISPLAY, { quietHours });
    commands[0].fail({ code: 3, message: "Connection lost" });

    expect(await sending).toContain("under Displays");
    expect(changes.failureOf("hall")).toContain("shows here");
    changes.noteDisplays([DISPLAY]);
    expect(changes.failureOf("hall")).not.toBe("");
    changes.noteDisplays([
      {
        ...DISPLAY,
        schedule: {
          dashboardId: null,
          automatic: false,
          minimumMinutes: null,
          longestMinutes: null,
          quietHours,
        },
      },
    ]);
    expect(changes.failureOf("hall")).toBe("");
  });

  it("count as stored if the news came before the answer was lost", async () => {
    const stored = (minimumMinutes: number): ScheduledDisplay => {
      const schedule = { ...NO_SCHEDULE, minimumMinutes };
      return { ...DISPLAY, schedule };
    };
    const lose = async (...news: ScheduledDisplay[]): Promise<string> => {
      const sending = changes.send(hass, DISPLAY, { minimumMinutes: 30 });
      for (const display of news) changes.noteDisplays([display]);
      commands.at(-1)?.fail({ code: 3, message: "Connection lost" });
      await sending;
      return changes.failureOf("hall");
    };

    // News of before the change prove nothing, nor do those that somebody else followed.
    changes.noteDisplays([stored(30)]);
    expect(await lose()).not.toBe("");
    expect(await lose(stored(30), stored(45))).not.toBe("");
    expect(await lose(stored(30))).toBe("");
  });

  it("count a list as stored by its dashboards, times and the IDs that were sent", async () => {
    const list: SentListEntry[] = [
      { dashboardId: "weather", minutes: 30 },
      { id: "y", dashboardId: "day", minutes: null },
    ];
    const sending = changes.send(hass, DISPLAY, { dashboardId: null, list });
    commands[0].fail({ code: 3, message: "Connection lost" });
    await sending;
    const tell = (first: number, second = "y") =>
      changes.noteDisplays([
        {
          ...DISPLAY,
          schedule: {
            ...NO_SCHEDULE,
            // The first list turns the updates on.
            automatic: true,
            list: [
              { id: "x", dashboardId: "weather", minutes: first },
              { id: second, dashboardId: "day", minutes: null },
            ],
          },
        },
      ]);

    tell(20);
    expect(changes.failureOf("hall")).not.toBe("");
    // The same dashboard twice, and the entries were not moved.
    tell(30, "z");
    expect(changes.failureOf("hall")).not.toBe("");
    tell(30);
    expect(changes.failureOf("hall")).toBe("");
  });

  it("do not take an entry for a new one that was there when the list was sent", async () => {
    const told = (id: string): ScheduledDisplay => {
      const second = { id, dashboardId: "day", minutes: 30 };
      const list = [{ id: "x", dashboardId: "weather", minutes: 30 }, second];
      return {
        ...DISPLAY,
        schedule: { ...NO_SCHEDULE, automatic: true, list },
      };
    };
    // The second was removed and added again, so that its turn begins anew.
    const list = [
      { id: "x", dashboardId: "weather", minutes: 30 },
      { dashboardId: "day", minutes: 30 },
    ];
    const sending = changes.send(hass, told("y"), { dashboardId: null, list });
    commands[0].fail({ code: 3, message: "Connection lost" });
    await sending;

    changes.noteDisplays([told("y")]);
    expect(changes.failureOf("hall")).not.toBe("");
    changes.noteDisplays([told("z")]);
    expect(changes.failureOf("hall")).toBe("");
  });
});
