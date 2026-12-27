import { describe, expect, it } from "vitest";
import { comingMoments, comingToday, nextChangeText } from "./coming-changes";
import { nextMoment } from "./display-rules";
import type { Clock } from "./moment-text";
import { dashboardWith } from "./test-support";
import type { ComingChange, ScheduledDisplay } from "./types";

const DAY = "2026-12-25T";
const dashboards = ["Weather", "Evening", "Calendar"].map((name) => ({
  ...dashboardWith(),
  id: name.toLowerCase(),
  name,
}));
const RULE = {
  id: "r",
  name: "Evening",
  enabled: true,
  triggers: [],
  show: {},
};
const LIST = [{ id: "a", dashboardId: "weather", minutes: 30 }];

const at = (
  time: string,
  dashboardId: string | null,
  cause: ComingChange["cause"],
  more: Partial<ComingChange> = {}
): ComingChange => ({ at: `${DAY}${time}Z`, dashboardId, cause, ...more });
const TOMORROW = "2026-12-26T00:00Z";
const EVENING = at("18:00", "evening", "rule", { ruleName: "Evening" });

const displayWith = (
  items: ComingChange[] | undefined,
  values: Partial<ScheduledDisplay> = {}
): ScheduledDisplay =>
  ({
    schedule: null,
    dashboard: null,
    running: null,
    pause: null,
    rules: [RULE],
    coming: items && { items, validUntil: TOMORROW },
    ...values,
  }) as ScheduledDisplay;

const clockAt = (time: string, language = "en"): Clock => ({
  language,
  locale: { language, time_format: "24" },
  timeZone: "UTC",
  now: new Date(`${DAY}${time}Z`),
});
const NOON = clockAt("12:00");
const linesOf = (display: ScheduledDisplay, clock = NOON): string[] =>
  comingToday(display, dashboards, clock)?.rows.map(({ time, what, more }) =>
    [time, what, more].filter(Boolean).join(" ")
  ) ?? [];

describe("what comes later today", () => {
  it("says what a rule shows, and what returns after it", () => {
    const items = [EVENING, at("20:00", "weather", "rule_ended")];

    expect(linesOf(displayWith(items))).toEqual([
      "18:00 Evening (rule Evening)",
      "20:00 back to Weather",
    ]);
  });

  it("names a message without an ID or a rule", () => {
    const items = [
      at("18:00", "message-0f3a", "rule_ended"),
      at("18:10", "weather", "rule_ended"),
      at("19:00", "message-0f3a", "pause_ended"),
    ];

    expect(linesOf(displayWith(items))).toEqual([
      "18:00 back to the message",
      "18:10 back to Weather",
      "19:00 A message (after the pause)",
    ]);
  });

  it("promises less for turns and for what depends on them", () => {
    const items = [
      at("13:00", "weather", "next", { ruleName: "Button" }),
      at("14:00", "calendar", "turn"),
      at("14:30", "weather", "turn", { inTurnUntil: `${DAY}18:00Z` }),
      EVENING,
      at("20:00", "weather", "rule_ended", { isLikely: true }),
      at("21:00", "calendar", "previous", {
        ruleName: "Button",
        isLikely: true,
      }),
      at("21:30", "weather", "turn", { inTurnUntil: "2026-12-26T00:00Z" }),
    ];

    expect(linesOf(displayWith(items))).toEqual([
      "13:00 Weather (rule Button)",
      "about 14:00 Calendar",
      "about 14:30 Weather · after that, in turn until 18:00",
      "18:00 Evening (rule Evening)",
      "20:00 probably back to Weather",
      "21:00 probably Calendar (rule Button)",
      "about 21:30 Weather · after that, in turn for the rest of the day",
    ]);
  });

  it("leaves out what is over, but not the turns that go on", () => {
    const items = [
      at("14:30", "weather", "turn", { inTurnUntil: `${DAY}18:00Z` }),
      at("19:00", "evening", "rule", { ruleName: "Evening" }),
    ];
    const display = displayWith(items);
    const evening = "19:00 Evening (rule Evening)";
    const wait = (clock: Clock) =>
      nextMoment(display, clock.now, comingMoments(display));

    expect(linesOf(display, clockAt("14:30"))).toEqual([
      "in turn until 18:00",
      evening,
    ]);
    // Nobody knows when the next turn is.
    expect(nextChangeText(display, dashboards, clockAt("14:30"))).toBe("");
    expect(linesOf(display, clockAt("18:00"))).toEqual([evening]);
    expect(wait(NOON)).toBe(150 * 60_000);
    expect(wait(clockAt("14:30"))).toBe(210 * 60_000);
    expect(wait(clockAt("18:00"))).toBe(60 * 60_000);
    // Then nothing is known any more.
    expect(wait(clockAt("19:00"))).toBe(300 * 60_000);
  });

  it("has no wrong name for a dashboard that it does not know", () => {
    const items = [
      at("18:00", "gone", "rule", { ruleName: "Evening" }),
      at("18:00", null, "pause_ended"),
      at("19:00", "weather", "pause_ended"),
    ];

    expect(linesOf(displayWith(items))).toEqual([
      "18:00 a dashboard (rule Evening)",
      "18:00 the pause ends",
      "19:00 Weather (after the pause)",
    ]);
  });
});

describe("what is said instead of changes", () => {
  const noteOf = (display: ScheduledDisplay, clock = NOON) => {
    const today = comingToday(display, dashboards, clock);
    return today && [today.nothing, today.help];
  };
  const others = "Rules that wait for something else are not listed.";
  const list = { schedule: { dashboardId: null, list: LIST }, rules: [] };

  it.each<[string, Partial<ScheduledDisplay>, string[] | undefined]>([
    ["with a rule", {}, ["Nothing more today.", others]],
    [
      "with a list",
      list as unknown as Partial<ScheduledDisplay>,
      ["Nothing more today.", ""],
    ],
    [
      "in a pause without an end",
      { pause: { until: null } },
      ["Nothing until you resume.", ""],
    ],
    [
      "in a pause until tomorrow",
      { pause: { until: "2026-12-26T12:00Z" } },
      ["Nothing more today.", ""],
    ],
    [
      "if there may be more",
      { coming: { items: [], validUntil: TOMORROW, isCut: true } },
      ["", others],
    ],
    ["if nobody knows", { coming: undefined }, undefined],
    ["without anything", { rules: [] }, undefined],
    [
      "with a rule that is turned off",
      { rules: [{ ...RULE, enabled: false }] as ScheduledDisplay["rules"] },
      undefined,
    ],
  ])("is right %s", (_when, values, expected) => {
    expect(noteOf(displayWith([], values))).toEqual(expected);
  });

  it("holds until the midnight of Home Assistant", () => {
    const night = { ...NOON, now: new Date("2026-12-26T00:00Z") };
    const paused = displayWith([], { pause: { until: null } });

    expect(noteOf(displayWith([EVENING]), clockAt("23:59"))).toEqual([
      "Nothing more today.",
      others,
    ]);
    expect(noteOf(displayWith([]), night)).toBeUndefined();
    expect(noteOf(paused, night)).toEqual(["Nothing until you resume.", ""]);
  });

  it("does not speak for the rest of a day that is longer for the reader", () => {
    const inZone = (timeZone: string, time: string) =>
      noteOf(displayWith([]), { ...clockAt(time), timeZone });

    expect(inZone("America/Los_Angeles", "22:20")).toBeUndefined();
    // It is tomorrow there already.
    expect(inZone("Europe/Berlin", "23:30")).toBeUndefined();
    expect(inZone("Europe/Berlin", "12:00")?.[0]).toBe("Nothing more today.");
  });
});

it("takes the name that the display tells, which can be newer", () => {
  const dashboard = {
    id: "weather",
    name: "Forecast",
    state: "ready",
  } as const;
  const display = displayWith([at("20:00", "weather", "rule_ended")], {
    dashboard,
  });

  expect(linesOf(display)).toEqual(["20:00 back to Forecast"]);
});

it("does not repeat the end of a pause in the overview", () => {
  const paused = (dashboardId: string | null) =>
    displayWith([at("18:00", dashboardId, "pause_ended"), EVENING]);

  expect(nextChangeText(paused(null), dashboards, NOON)).toBe("");
  expect(nextChangeText(paused("weather"), dashboards, NOON)).toBe(
    "Next: Weather (after the pause)"
  );
});

it("names only the next change in the overview", () => {
  const items = [at("14:00", "calendar", "turn"), EVENING];
  const display = displayWith(items);

  expect(nextChangeText(display, dashboards, NOON)).toBe(
    "Next: about 14:00 Calendar"
  );
  expect(nextChangeText(display, dashboards, clockAt("14:00"))).toBe(
    "Next: 18:00 Evening"
  );
  expect(nextChangeText(displayWith(undefined), dashboards, NOON)).toBe("");
});
