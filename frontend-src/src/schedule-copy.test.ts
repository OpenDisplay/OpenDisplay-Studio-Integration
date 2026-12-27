import { describe, expect, it } from "vitest";
import type { Clock } from "./moment-text";
import {
  changedRows,
  copyFailure,
  intervalToAllow,
  noteTexts,
  problemTexts,
  reviewFailure,
  whyNotTo,
  type CopiedSchedule,
  type CopyProblem,
  type CopyReview,
} from "./schedule-copy";
import { dashboardWith } from "./test-support";
import type {
  Dashboard,
  DisplayRule,
  DisplaySchedule,
  ScheduledDisplay,
} from "./types";

const CLOCK: Clock = {
  language: "en",
  locale: { language: "en", time_format: "24" },
  timeZone: "UTC",
  now: new Date("2026-12-25T10:00:00Z"),
};
const SCHEDULE: DisplaySchedule = {
  dashboardId: "day",
  automatic: true,
  minimumMinutes: null,
  longestMinutes: null,
  quietHours: null,
};
const RULE: DisplayRule = {
  id: "r",
  name: "Morning",
  enabled: true,
  triggers: [{ trigger: "time", at: "07:00:00" }],
  show: { dashboardId: "weather" },
  forMinutes: 10,
  until: null,
  urgent: false,
};
const LIST = [
  { id: "a", dashboardId: "weather", minutes: 30 },
  { id: "b", dashboardId: "day", minutes: null },
];

const dashboard = (
  id: string,
  name: string,
  values: Partial<Dashboard> = {}
): Dashboard => {
  const base = dashboardWith();
  const display = { ...base.display, deviceId: null, width: 800, height: 480 };
  return { ...base, id, name, status: "ready", display, ...values };
};
const ALL = [
  dashboard("day", "My day"),
  dashboard("weather", "Weather"),
  dashboard("other", "Weather"),
  dashboard("half", "Half done", { status: "draft" }),
];

const display = (
  name: string,
  schedule: DisplaySchedule | null = null,
  values: Partial<ScheduledDisplay> = {}
): ScheduledDisplay => ({
  deviceId: name.toLowerCase(),
  name,
  isLoaded: true,
  width: 800,
  height: 480,
  power: "battery",
  battery: null,
  schedule,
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
  ...values,
});
const HALL = display("Hall", SCHEDULE);
const KITCHEN = display("Kitchen");

const copied = (
  schedule: Partial<DisplaySchedule> = {},
  rules: CopiedSchedule["rules"] = []
): CopiedSchedule => ({ schedule: { ...SCHEDULE, ...schedule }, rules });
const review = (values: Partial<CopyReview>): CopyReview => ({
  before: copied(),
  after: copied(),
  problems: [],
  notes: [],
  token: "t",
  ...values,
});
const rows = (values: Partial<CopyReview>) =>
  changedRows(review(values), KITCHEN, ALL, CLOCK);

describe("what a copy changes", () => {
  it("names each setting that changes, before and after", () => {
    const quietHours = { from: "22:00", to: "06:00" };
    const before = copied({ quietHours, minimumMinutes: 15 }, [RULE]);
    const after = copied(
      {
        dashboardId: null,
        list: LIST,
        automatic: false,
        minimumMinutes: 10,
        longestMinutes: 120,
      },
      [{ ...RULE, name: "Next", enabled: false, show: { move: "next" } }]
    );

    expect(rows({ before, after })).toEqual([
      {
        label: "Usual dashboard",
        before: ["My day"],
        after: [
          "List of 2 dashboards",
          "Weather: 30 minutes",
          "My day: Until a rule moves on",
        ],
      },
      { label: "Keep up to date", before: ["On"], after: ["Off"] },
      {
        label: "Shortest interval",
        before: ["15 minutes"],
        after: ["10 minutes"],
      },
      {
        label: "Longest interval",
        before: ["Default (1 hour)"],
        after: ["2 hours"],
      },
      { label: "Quiet hours", before: ["22:00 – 06:00"], after: ["None"] },
      {
        label: "Rules",
        before: ["Morning · Shows Weather for 10 minutes · Started by: 07:00"],
        after: ["Next · Goes to the next dashboard · Started by: 07:00 · Off"],
      },
    ]);
  });

  it("names a list that is only kept, and what a display without a schedule gets", () => {
    const after = copied({ list: LIST });

    expect(rows({ before: null, after })).toEqual([
      {
        label: "Usual dashboard",
        before: ["No usual dashboard"],
        after: [
          "My day",
          "This display also has a list of 2 dashboards. It is kept.",
        ],
      },
      { label: "Keep up to date", before: ["Off"], after: ["On"] },
    ]);
  });

  it("does not count new IDs, but what only reads the same", () => {
    const before = copied({ list: LIST }, [RULE]);
    const list = LIST.map((entry) => ({ ...entry, id: `new-${entry.id}` }));
    const isSame = copied({ list }, [{ ...RULE, id: "new" }]);
    expect(rows({ before, after: isSame })).toEqual([]);

    // Both are called Weather, and nobody can tell two sensors apart here.
    const door = (id: string) => [{ trigger: "state", entity_id: id }];
    const changed = rows({
      before: copied({ dashboardId: "weather" }, [
        { ...RULE, triggers: door("a.a") },
      ]),
      after: copied({ dashboardId: "other" }, [
        { ...RULE, triggers: door("b.b") },
      ]),
    });
    expect(changed.map(({ label }) => label)).toEqual([
      "Usual dashboard",
      "Rules",
    ]);
    expect(changed.every((one) => `${one.before}` === `${one.after}`)).toBe(
      true
    );
  });
});

describe("what is in the way of a copy", () => {
  const problem = (values: Partial<CopyProblem>): CopyProblem => ({
    code: "dashboard_draft",
    place: "dashboard",
    dashboardId: "half",
    dashboardName: "Half done",
    ...values,
  });
  const tooShort = (minutes: number, entryId: string) =>
    problem({
      code: "turn_too_short",
      place: "list",
      entryId,
      dashboardName: "Weather",
      minutes,
      minimumMinutes: 15,
    });
  const after = copied({ dashboardId: null, list: LIST });

  it("has the place of each problem and what is wrong there", () => {
    const problems = [
      problem({}),
      problem({ place: "list", entryId: "b", code: "dashboard_broken" }),
      problem({
        place: "rule",
        ruleName: "Laundry",
        code: "display_size",
        dashboardName: "Badge",
        pictureSize: "296 x 128",
      }),
      problem({
        place: "rule",
        ruleName: "Old",
        code: "dashboard_unknown",
        dashboardName: null,
      }),
      tooShort(10, "a"),
    ];

    expect(problemTexts(review({ after, problems }), "en")).toEqual([
      "Usual dashboard: Half done (draft)",
      "Half done (broken), number 2 in the list",
      "Rule “Laundry”: Badge (other size) · 296 x 128",
      "Rule “Old”: A deleted dashboard",
      "Weather, number 1 in the list: 10 minutes is shorter than the shortest interval of this display, 15 minutes.",
    ]);
  });

  it("offers the interval of the shortest turn, if that solves everything", () => {
    const problems = [tooShort(12, "a"), tooShort(10, "b")];
    const allowed = (all: CopyProblem[]) =>
      intervalToAllow(review({ after, problems: all }), KITCHEN);

    expect(allowed(problems)).toBe(10);
    expect(allowed([...problems, problem({})])).toBeUndefined();
    expect(allowed([])).toBeUndefined();
  });

  it("greys out a display of another size, or of none that is known", () => {
    const why = (values: Partial<ScheduledDisplay>) =>
      whyNotTo(HALL, { ...KITCHEN, ...values });

    expect(why({})).toBe("");
    expect(why({ width: 480, height: 800 })).toContain("another size");
    expect(why({ width: null, height: null })).toContain(
      "has to reach the display first"
    );
  });
});

it("says once for each rule what is not simply copied", () => {
  const replaced = { code: "button_replaced", ruleName: "Next" } as const;
  const notes = [
    { code: "longest_raised" } as const,
    replaced,
    replaced,
    { code: "rule_left_out", ruleName: null } as const,
  ];

  expect(noteTexts(review({ notes }), HALL, KITCHEN)).toEqual([
    "The longest interval gets longer, because it cannot be below the shortest one.",
    "Rule “Next”: The same button of Kitchen starts it, not that of Hall.",
    "Rule “Unnamed rule”: Studio cannot use this rule, so it is left out.",
  ]);
});

it("says why there is no review, and what became of a copy", () => {
  const lost = { code: 3, message: "Connection lost" };
  expect(reviewFailure(lost, HALL)).toBe("Home Assistant does not answer");
  expect(reviewFailure({ code: "no_schedule" }, HALL)).toContain(
    "Hall: This display has no usual dashboard yet"
  );
  expect(reviewFailure({ code: "display_unavailable" }, HALL)).toContain(
    "cannot reach the display now"
  );

  // Only then can it be stored.
  for (const error of [lost, { code: "save_unconfirmed" }]) {
    expect(copyFailure(error)).toContain("does not know whether");
  }
  for (const code of ["schedule_changed", "copy_refused"]) {
    expect(copyFailure({ code })).toContain("nothing was copied");
  }
});
