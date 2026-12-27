import { afterEach, describe, expect, it } from "vitest";
import {
  afterSendText,
  isChangedAs,
  pauseChoices,
  pausedText,
  pauseFailure,
} from "./display-pause";
import { applyLanguage } from "./i18n";
import type { Clock } from "./moment-text";
import { dashboardWith } from "./test-support";
import type { Pause, ScheduledDisplay } from "./types";

const displayWith = (values: Partial<ScheduledDisplay>): ScheduledDisplay =>
  ({
    name: "Kitchen",
    pause: null,
    schedule: {
      dashboardId: "weather",
      automatic: true,
      minimumMinutes: null,
      longestMinutes: null,
      quietHours: null,
    },
    dashboard: { id: "weather", name: "Weather", state: "ready" },
    ...values,
  }) as ScheduledDisplay;

const CLOCK: Clock = {
  language: "en",
  locale: { language: "en", time_format: "24" },
  timeZone: "Europe/Berlin",
  now: new Date("2026-12-25T21:30:00Z"),
};
const textFor = (until: string | null, clock: Partial<Clock> = {}): string =>
  pausedText(displayWith({ pause: { until } }), { ...CLOCK, ...clock });

afterEach(() => applyLanguage("en"));

describe("the lengths of a pause", () => {
  it.each([
    ["en", ["1 hour", "4 hours", "1 day", "1 week", "Until I resume"]],
    ["de", ["1 Stunde", "4 Stunden", "1 Tag", "1 Woche", "Bis ich fortsetze"]],
    [
      "pl",
      ["1 godzina", "4 godziny", "1 dzień", "1 tydzień", "Dopóki nie wznowię"],
    ],
  ])("are named in %s", (language, labels) => {
    applyLanguage(language);
    const choices = pauseChoices(language);

    expect(choices.map(({ label }) => label)).toEqual(labels);
    expect(choices.map(({ value }) => value)).toEqual([
      60,
      240,
      1440,
      10_080,
      null,
    ]);
  });
});

describe("a paused display", () => {
  it("says until when, with the day if that is not today", () => {
    expect(textFor("2026-12-25T22:30:00Z")).toBe("Paused until 23:30");
    // It is after midnight at home, and not yet in London.
    expect(textFor("2026-12-25T23:20:00Z")).toBe("Paused until Sat 00:20");
    expect(textFor("2027-01-01T21:30:00Z")).toBe(
      "Paused until Fri, Jan 1, 22:30"
    );
  });

  it("uses the clock of the profile", () => {
    const locale = { language: "en", time_format: "12" } as const;

    expect(textFor("2026-12-25T22:30:00Z", { locale })).toMatch(
      /^Paused until 11:30\sPM$/
    );
  });

  it("can wait for the user", () => {
    expect(textFor(null)).toBe("Paused until you resume");
  });

  it("is not claimed without a pause", () => {
    expect(pausedText(displayWith({}), CLOCK)).toBe("");
  });

  // The clock of the browser may be wrong, so the backend says when it is over.
  it("stays paused until the backend tells otherwise", () => {
    expect(textFor("2026-12-25T21:00:00Z")).toBe("Paused until 22:00");
  });
});

describe("a change without an answer", () => {
  const withEnd: Pause = { until: "2026-12-25T22:30:00Z" };
  const withoutEnd: Pause = { until: null };

  it.each([
    ["resume", null, true],
    ["resume", withEnd, false],
    [60, withEnd, true],
    [60, withoutEnd, false],
    [60, null, false],
    [null, withoutEnd, true],
    [null, withEnd, false],
  ])("%s is stored with %o: %s", (asked, pause, isStored) => {
    const display = displayWith({ pause });

    expect(
      isChangedAs(
        display,
        asked === "resume"
          ? { type: "resume" }
          : { type: "pause", minutes: asked as number | null, replaces: null }
      )
    ).toBe(isStored);
  });

  it("is not taken for the pause that it was to replace", () => {
    const later: Pause = { until: "2027-01-01T21:30:00Z" };
    const aWeek = {
      type: "pause",
      minutes: 10_080,
      replaces: withEnd,
    } as const;

    expect(isChangedAs(displayWith({ pause: { ...withEnd } }), aWeek)).toBe(
      false
    );
    expect(isChangedAs(displayWith({ pause: later }), aWeek)).toBe(true);
    const noEnd = {
      type: "pause",
      minutes: null,
      replaces: withoutEnd,
    } as const;
    // Nothing tells them apart, and nothing has to.
    expect(isChangedAs(displayWith({ pause: withoutEnd }), noEnd)).toBe(true);
  });
});

const LAUNDRY = { ...dashboardWith(), id: "laundry", name: "Laundry" };
const sentTo = (
  values: Partial<ScheduledDisplay>,
  isThere = true,
  sentId = "day"
) => afterSendText(displayWith(values), sentId, isThere, [LAUNDRY], CLOCK);

describe("after a picture was sent", () => {
  it("the usual dashboard returns, but not in a pause", () => {
    expect(sentTo({})).toContain("which returns at the next update");
    const text = sentTo({ pause: { until: null } });

    expect(text).toBe(
      "Kitchen is paused. This picture stays until the pause ends, or until you send another one."
    );
  });

  it("a paused display says so also if nothing would return", () => {
    expect(sentTo({ schedule: null })).toBeUndefined();
    expect(sentTo({ schedule: null, pause: { until: null } })).toContain(
      "Kitchen is paused."
    );
  });
});

it("does not say that a picture stays which is not there", () => {
  const pause: Pause = { until: null };
  expect(sentTo({ pause }, false)).toBeUndefined();
  expect(sentTo({}, false)).toContain("returns");
});

describe("after a picture was sent while a rule runs", () => {
  const rule = { kind: "rule", ruleId: "r", dashboardId: "laundry" } as const;
  const running = { ...rule, endsAt: "2026-12-25T21:40:00Z" };

  it("the dashboard of the rule comes back as long as that runs", () => {
    expect(sentTo({ running })).toBe(
      "A rule shows “Laundry” until 22:40. If Kitchen is updated before then, that dashboard comes back."
    );
    // Also if that is what the display shows anyway, or nobody knows it.
    expect(sentTo({ running: { ...rule, dashboardId: "weather" } })).toBe(
      "A rule shows “Weather”. At the next update of Kitchen, that dashboard comes back."
    );
    expect(sentTo({ running: { ...rule, dashboardId: "new" } })).toContain(
      "A rule shows another dashboard."
    );
  });

  it("no dashboard is promised that nobody knows to come", () => {
    // The rule is over, and an earlier one may still run.
    const isOver = { ...rule, endsAt: "2026-12-25T21:30:00Z" };
    expect(sentTo({ running: isOver })).toBeUndefined();
    // It is there already, or it was sent.
    const lastDashboardId = "laundry";
    expect(sentTo({ running, lastDashboardId })).toBeUndefined();
    expect(sentTo({ running }, true, "laundry")).toBeUndefined();
    // Nothing goes out while the rule runs, and the picture stays when it ends.
    const { schedule } = displayWith({});
    const isOff = { ...schedule!, automatic: false };
    expect(sentTo({ running, schedule: isOff })).toBeUndefined();
    expect(sentTo({ running, pause: { until: null } })).toContain("is paused");
  });
});

describe("a pause that was refused", () => {
  it("is explained", () => {
    expect(pauseFailure({ code: "invalid_pause", message: "no" })).toBe(
      "This pause is not possible. Nothing changed."
    );
    expect(pauseFailure({ code: "display_unknown", message: "no" })).toContain(
      "does not know this display"
    );
    expect(pauseFailure({ code: 3 })).toContain("No answer came");
  });
});
