import { describe, expect, it } from "vitest";
import { attentionFirst, attentionOf, lastUpdateText } from "./display-health";
import type { Clock } from "./moment-text";
import type {
  DisplayHealth,
  LastPicture,
  LastSend,
  ScheduledDisplay,
} from "./types";

const CLOCK: Clock = {
  language: "en",
  locale: { language: "en", time_format: "24" },
  timeZone: "UTC",
  now: new Date("2026-12-24T18:20:00Z"),
};
const DAY = { id: "day", name: "My day", state: "ready" as const };

const display = (changes: Partial<ScheduledDisplay> = {}): ScheduledDisplay =>
  ({
    deviceId: "hallway",
    isLoaded: true,
    power: "battery",
    battery: null,
    dashboard: DAY,
    pause: null,
    ...changes,
  }) as ScheduledDisplay;

const health = (changes: Partial<DisplayHealth> = {}): DisplayHealth => ({
  deviceId: "hallway",
  battery: null,
  isReachable: null,
  signal: null,
  lastContactAt: null,
  firmware: null,
  model: null,
  capabilities: null,
  lastConfirmed: null,
  lastHandedOver: null,
  lastProblem: null,
  waiting: null,
  ...changes,
});

const send = (changes: Partial<LastSend>): LastSend =>
  ({ dashboardId: "day", result: "failed", ...changes }) as LastSend;

const reasons = (...args: Parameters<typeof attentionOf>): string[] =>
  attentionOf(...args).map(({ text }) => text);

describe("what needs attention", () => {
  it("is told in the order of its weight", () => {
    const wrong = display({
      isLoaded: false,
      marginsError: "margins",
      dashboard: { ...DAY, state: "draft" },
      battery: { level: 12, isLow: true },
    });
    const lastProblem = send({ result: "dropped", reason: "expired" });

    expect(reasons(wrong, health({ isReachable: false, lastProblem }))).toEqual(
      [
        "Some settings cannot be used",
        "The dashboard is a draft",
        "The last picture did not arrive",
        "Battery low (12 %)",
        "Not reachable now",
      ]
    );
  });

  it("is nothing that is unknown, paused, asleep or waiting", () => {
    const quiet = display({
      pause: { until: null },
      battery: { level: null, isLow: false },
    });
    const waiting = send({ result: "queued" });

    expect(reasons(quiet, health({ waiting }))).toEqual([]);
    expect(reasons(quiet, undefined)).toEqual([]);
  });

  it("names a deleted dashboard once, although its send failed too", () => {
    const deleted = display({ dashboard: { ...DAY, state: "deleted" } });
    const lastProblem = send({ reason: "dashboard_unknown" });
    const other = { ...lastProblem, dashboardId: "weather" };

    expect(reasons(deleted, health({ lastProblem }))).toHaveLength(1);
    expect(reasons(deleted, health({ lastProblem: other }))).toHaveLength(2);
  });

  it("puts its displays first and keeps the order otherwise", () => {
    const rows = ["attic", "hall", "kitchen", "office"].map((deviceId) =>
      display({ deviceId, isLoaded: !["hall", "office"].includes(deviceId) })
    );

    expect(attentionFirst(rows, undefined)).toEqual([
      "hall",
      "office",
      "attic",
      "kitchen",
    ]);
  });
});

describe("the last update", () => {
  const got = (sendId: string) => ({ sendId }) as LastPicture;
  const updated = display({ lastDeliveredAt: "2026-12-24T18:10:00Z" });

  it.each([
    ["confirmed", health({ lastConfirmed: got("a") }), "Last update: 18:10"],
    [
      "handed over after a confirmed one",
      health({ lastConfirmed: got("a"), lastHandedOver: got("b") }),
      "Last sent: 18:10 (not confirmed)",
    ],
    [
      "handed over before a restart",
      health(),
      "Last sent: 18:10 (not confirmed)",
    ],
  ])("is told as what it was: %s", (_what, known, text) => {
    expect(lastUpdateText(updated, known, CLOCK)).toBe(text);
  });
});
