import { describe, expect, it } from "vitest";
import type { Clock } from "./moment-text";
import {
  basisOf,
  changedRows,
  copyNews,
  hasTimes,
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
  changedRows(review(values), HALL, KITCHEN, ALL, CLOCK);
const linesOf = (values: Partial<CopyReview>, label: string) =>
  rows(values).find((row) => row.label === label);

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

  it("tells two kept lists apart, and that they are not in use", () => {
    const other = [{ id: "c", dashboardId: "other", minutes: 20 }, LIST[1]];

    expect(
      rows({ before: copied({ list: LIST }), after: copied({ list: other }) })
    ).toEqual([
      {
        label: "Usual dashboard",
        before: [
          "My day",
          "List of 2 dashboards · not in use now",
          "Weather: 30 minutes",
          "My day: Until a rule moves on",
        ],
        after: [
          "My day",
          "List of 2 dashboards · not in use now",
          "Weather: 20 minutes",
          "My day: Until a rule moves on",
        ],
      },
    ]);
  });

  it("does not count new IDs", () => {
    const before = copied({ list: LIST }, [RULE]);
    const list = LIST.map((entry) => ({ ...entry, id: `new-${entry.id}` }));
    const after = copied({ list }, [{ ...RULE, id: "new" }]);

    expect(rows({ before, after })).toEqual([]);
  });

  it("marks what reads as it does now but is another one, beside a new rule", () => {
    const door = (id: string): DisplayRule => ({
      ...RULE,
      triggers: [{ trigger: "state", entity_id: id }],
    });
    const words =
      "Morning · Shows Weather for 10 minutes · Started by: something in Home Assistant";
    const before = copied({}, [door("a.front"), door("a.side")]);
    const after = copied({}, [
      door("a.front"),
      door("a.back"),
      { ...RULE, name: "New", show: { move: "next" } },
    ]);
    expect(linesOf({ before, after }, "Rules")?.after).toEqual([
      words,
      `${words} · differs in details`,
      "New · Goes to the next dashboard · Started by: 07:00",
    ]);

    // What stays is found wherever it is, so only what is another one is marked.
    const ruleRow = (now: string[], next: string[]) =>
      linesOf(
        {
          before: copied({}, now.map(door)),
          after: copied({}, next.map(door)),
        },
        "Rules"
      )?.after;
    const [front, back, side] = ["a.front", "a.back", "a.side"];
    const cases = [
      ruleRow([front, back], [back]),
      ruleRow([front], [front, back]),
      ruleRow([front, back], [back, side]),
      ruleRow([front, back], [back, front]),
    ];
    expect(cases).toEqual([
      [words],
      [words, words],
      [words, `${words} · differs in details`],
      [words, words, "in another order"],
    ]);

    // Two dashboards have the same name.
    const showing = (dashboardId: string) =>
      copied({ dashboardId }, [{ ...RULE, show: { dashboardId } }]);
    const changed = rows({
      before: showing("weather"),
      after: showing("other"),
    });
    expect(changed.map(({ after: lines }) => lines)).toEqual([
      ["Weather · differs in details"],
      [
        "Morning · Shows Weather for 10 minutes · Started by: 07:00 · differs in details",
      ],
    ]);
  });

  it("never calls a dashboard deleted that is only new here", () => {
    const after = copied({ dashboardId: "new", list: LIST }, [
      { ...RULE, show: { dashboardId: "new" } },
    ]);
    const known = { id: "new", name: "Brand new", state: "ready" } as const;
    const firstLines = (source: ScheduledDisplay) =>
      changedRows(review({ after }), source, KITCHEN, ALL, CLOCK).map(
        (row) => row.after[0]
      );

    expect(firstLines({ ...HALL, dashboard: known })).toEqual([
      "Brand new",
      "Morning · Shows Brand new for 10 minutes · Started by: 07:00",
    ]);
    expect(firstLines(HALL)).toEqual([
      "A dashboard",
      "Morning · Shows a dashboard for 10 minutes · Started by: 07:00",
    ]);
  });

  it("shows a longest interval that only changes in effect", () => {
    const before = copied({ minimumMinutes: 120 });
    const after = copied({ minimumMinutes: 10 });

    expect(linesOf({ before, after }, "Longest interval")).toEqual({
      label: "Longest interval",
      before: ["Default (2 hours)"],
      after: ["Default (1 hour)"],
    });
    expect(
      linesOf({ after: copied({ minimumMinutes: 15 }) }, "Shortest interval")
    ).toMatchObject({
      before: ["Default (15 minutes)"],
      after: ["15 minutes"],
    });
  });

  it("knows whether there are times of the day, and when a review is old", () => {
    const quietHours = { from: "22:00", to: "06:00" };
    expect(hasTimes(review({}))).toBe(false);
    expect(hasTimes(review({ before: copied({ quietHours }) }))).toBe(true);
    expect(hasTimes(review({ after: copied({}, [RULE]) }))).toBe(true);

    const basis = basisOf([HALL, KITCHEN]);
    const pause = { until: null } as ScheduledDisplay["pause"];
    expect(basisOf([HALL, { ...KITCHEN, pause }])).toBe(basis);
    const changes: Array<Partial<ScheduledDisplay>> = [
      { name: "Bed" },
      { rules: [RULE] },
      { width: 296, height: 128 },
      { defaults: { minimumMinutes: 1, longestMinutes: 60 } },
    ];
    for (const change of changes) {
      expect(basisOf([HALL, { ...KITCHEN, ...change }])).not.toBe(basis);
    }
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
        displaySize: "800 x 480",
      }),
      problem({
        place: "rule",
        ruleName: "",
        code: "dashboard_unknown",
        dashboardName: null,
      }),
      tooShort(10, "a"),
    ];

    expect(problemTexts(review({ after, problems }), "en")).toEqual([
      "Usual dashboard: Half done (draft)",
      "Half done (broken), number 2 in the list",
      "Rule “Laundry”: Badge (other size) · 296 x 128 instead of 800 x 480",
      "Rule “Unnamed rule”: A deleted dashboard",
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
  const replaced = (ruleId: string, button: number) =>
    ({
      code: "button_replaced",
      ruleId,
      ruleName: "Next",
      from: `event.hall_${button}`,
      to: `event.kitchen_${button}`,
    }) as const;
  const withButtons = (one: ScheduledDisplay): ScheduledDisplay => ({
    ...one,
    buttons: [1, 2].map((button) => ({
      entityId: `event.${one.deviceId}_${button}`,
      name: `Button ${button}`,
      pressType: "pressed",
    })),
  });
  const notes = [
    { code: "turns_left_out", count: 2 } as const,
    { code: "longest_raised", from: 5, to: 15 } as const,
    // One button twice and another one in a rule, and another rule with the same name.
    replaced("a", 1),
    replaced("a", 1),
    replaced("a", 2),
    replaced("b", 1),
    replaced("b", 3),
    { code: "rule_left_out", ruleId: "c", ruleName: "" } as const,
  ];
  const next = (from: string, to: string) =>
    `Rule “Next”: ${to} (Kitchen) starts it, not ${from} (Hall).`;
  const [source, target] = [HALL, KITCHEN].map(withButtons);

  expect(noteTexts(review({ notes }), source, target, "en")).toEqual([
    "Damaged entries of the list are left out: 2",
    "In the copy, the longest interval becomes 15 minutes instead of 5 minutes, because it cannot be below the shortest one.",
    next("Button 1", "Button 1"),
    next("Button 2", "Button 2"),
    next("Button 1", "Button 1"),
    // One that is not known here.
    next("event.hall_3", "event.kitchen_3"),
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
    expect(copyNews(error)).toContain("does not know whether");
  }
  expect(copyNews({ code: "schedule_changed" })).toBe(
    "Something was changed meanwhile. Nothing has been copied, so look at this again."
  );
  // Another refusal has a text of its own.
  expect(copyNews({ code: "unauthorized" })).toBe("");
});
