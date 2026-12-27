import { describe, expect, it } from "vitest";
import {
  attentionFirst,
  attentionOf,
  conditionFacts,
  lastUpdateText,
} from "./display-health";
import type { Clock } from "./moment-text";
import type {
  DisplayCapabilities,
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

describe("the condition", () => {
  const facts = (...[shown, known]: Parameters<typeof attentionOf>) =>
    Object.fromEntries(
      conditionFacts(shown, known, CLOCK).map(({ label, value }) => [
        label,
        value,
      ])
    );

  it("says unknown instead of a guess", () => {
    expect(facts(display(), health())).toEqual({
      Battery: "Unknown",
      Bluetooth: "Unknown",
      Signal: "Unknown",
      "Last heard by Bluetooth": "Unknown",
      Model: "Unknown",
      Firmware: "Unknown",
      "What it has": "Known once Home Assistant reaches the display",
    });
  });

  it("names what is known, and what the display does not tell", () => {
    const capabilities: DisplayCapabilities = {
      width: 800,
      height: 480,
      colors: ["black", "white", "red"],
      power: "external",
      buttons: 2,
      hasTouch: false,
      hasLight: true,
      hasBuzzer: false,
      hasNfc: null,
      hasWifi: null,
      hasClimateSensor: false,
    };
    const known = health({
      isReachable: true,
      signal: -67,
      lastContactAt: "2026-12-24T18:19:00Z",
      firmware: "1.8",
      model: "EP75",
      capabilities,
    });

    // One on a cable has no battery to tell of.
    expect(facts(display({ power: "external" }), known)).toEqual({
      Bluetooth: "Reachable",
      Signal: "Good (−67 dBm)",
      "Last heard by Bluetooth": "18:19",
      Model: "EP75",
      Firmware: "1.8",
      Colors: "Black / white / red",
      "What it has": "2 buttons, light. Unknown: NFC, Wi-Fi",
    });
  });

  it.each([
    [-60, "Strong"],
    [-75, "Good"],
    [-90, "Weak"],
    [-91, "Very weak"],
  ])("calls %i dBm by its strength", (signal, word) => {
    const { Signal } = facts(display(), health({ signal }));
    expect(Signal).toBe(`${word} (−${-signal} dBm)`);
  });
});
