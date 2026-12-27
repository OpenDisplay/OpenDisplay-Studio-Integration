import { describe, expect, it } from "vitest";
import { UNKNOWN_HEALTH } from "./dev-health";
import {
  attentionOf,
  conditionFacts,
  lastUpdateOf,
  needingAttention,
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
  ...UNKNOWN_HEALTH,
  deviceId: "hallway",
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
        "My day (draft)",
        "The last update failed",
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

  it("hides a failure only if it is about what is wrong now", () => {
    const deleted = display({ dashboard: { ...DAY, state: "deleted" } });
    const lastProblem = send({ reason: "dashboard_unknown" });
    const other = { ...lastProblem, dashboardId: "weather" };
    const earlier = send({ reason: "dashboard_draft" });

    expect(reasons(deleted, health({ lastProblem }))).toHaveLength(1);
    expect(reasons(deleted, health({ lastProblem: other }))).toHaveLength(2);
    expect(reasons(deleted, health({ lastProblem: earlier }))).toHaveLength(2);
  });

  it("tells a display that is not loaded from one out of reach", () => {
    const [near, far] = [true, false].map((isReachable) =>
      health({ isReachable })
    );

    expect(reasons(display(), far)).toEqual(["Not reachable by Bluetooth"]);
    // OpenDisplay reaches one with a damaged configuration too.
    expect(reasons(display({ isLoaded: false }), near)).toEqual([
      "Not reachable now",
    ]);
  });

  it("is found by what is told of the display and of its health", () => {
    const rows = ["attic", "hall", "kitchen"].map((deviceId) =>
      display({ deviceId, isLoaded: deviceId !== "hall" })
    );
    const readings = new Map([["kitchen", health({ isReachable: false })]]);

    const found = needingAttention(rows, readings);
    expect(found.map(({ deviceId }) => deviceId)).toEqual(["hall", "kitchen"]);
  });
});

describe("the last update", () => {
  const got = (sendId: string, at: string) => ({ sendId, at }) as LastPicture;
  const arrived = got("a", "2026-12-24T18:10:00.5Z");
  const handedOver = got("b", "2026-12-24T18:15:00.5Z");
  const SENT = "Last sent: 18:15 (not confirmed)";

  it.each([
    [
      "confirmed",
      health({ lastConfirmed: arrived }),
      "2026-12-24T18:10:00.4Z",
      { picture: arrived, text: "Last update: 18:10", newer: "" },
    ],
    [
      "handed over after a confirmed one",
      health({ lastConfirmed: arrived, lastHandedOver: handedOver }),
      handedOver.at,
      { picture: arrived, text: "Last update: 18:10", newer: SENT },
    ],
    [
      "handed over, then Home Assistant restarted",
      health({ lastConfirmed: arrived }),
      handedOver.at,
      { picture: arrived, text: "Last update: 18:10", newer: SENT },
    ],
    [
      "only handed over",
      health({ lastHandedOver: handedOver }),
      handedOver.at,
      { picture: handedOver, text: SENT, newer: "" },
    ],
    [
      "told without a word about its health",
      undefined,
      handedOver.at,
      { picture: undefined, text: SENT, newer: "" },
    ],
  ])("is told as what it was: %s", (_what, known, lastDeliveredAt, told) => {
    const shown = display({ lastDeliveredAt });
    expect(lastUpdateOf(shown, known, CLOCK)).toEqual(told);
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
    expect(facts(display({ isLoaded: false }), health())).toEqual({
      Battery: "Unknown",
      Bluetooth: "Unknown",
      Signal: "Unknown",
      "Last heard by Bluetooth": "Unknown",
      Firmware: "Unknown",
      Colors: "Unknown",
      "What it has": "Unknown",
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
      capabilities,
    });

    // One on a cable has no battery to tell of.
    expect(facts(display({ power: "external" }), known)).toEqual({
      Bluetooth: "Reachable",
      Signal: "-67 dBm",
      "Last heard by Bluetooth": "18:19",
      Firmware: "1.8",
      Colors: "Black / white / red",
      "What it has": "2 buttons, light. Unknown: NFC, Wi-Fi",
    });
    expect(facts(display(), health({ signal: 2 })).Signal).toBe("2 dBm");
  });

  it("denies extras only if nothing is unknown", () => {
    const none = {
      buttons: 0,
      hasTouch: false,
      hasLight: false,
      hasBuzzer: false,
      hasNfc: false,
      hasWifi: false,
      hasClimateSensor: false,
    };
    const extras = (changes: Partial<DisplayCapabilities>) => {
      const capabilities = { colors: [], ...none, ...changes };
      const known = { capabilities } as Partial<DisplayHealth>;
      return facts(display(), health(known))["What it has"];
    };

    expect(extras({})).toBe("No buttons or other extras");
    expect(extras({ hasNfc: null })).toBe("Unknown: NFC");
  });
});
