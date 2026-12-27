import { describe, expect, it } from "vitest";
import {
  lacksMove,
  listRows,
  picturesText,
  shownText,
  turnEnd,
} from "./display-lists";
import { hangingRotation } from "./display-margins";
import { afterSendText } from "./display-pause";
import { nextMoment } from "./display-rules";
import {
  changesToKeep,
  isKeptWith,
  nextUpdateText,
  replacedText,
} from "./display-schedules";
import type { Clock } from "./moment-text";
import { dashboardWith } from "./test-support";
import type {
  Dashboard,
  DisplayRule,
  ListEntry,
  ScheduledDisplay,
  StoredRule,
} from "./types";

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
/** Only one of them can be shown, however many there are. */
const ONE_LEFT = ["weather", "half", "gone", "weather"].map(
  (dashboardId, place) => ({ id: `${place}`, dashboardId, minutes: 30 })
);
const TEXTS = {
  replaces: (_display: string, name: string) => name,
  replacesList: (_display: string, count: number) => `list of ${count}`,
};
const RULE = { kind: "rule", ruleId: "r", dashboardId: "day" } as const;

const now = (values: Partial<ScheduledDisplay> = {}): string[] =>
  listRows(displayWith(values), ALL)
    .filter(({ isTurn }) => isTurn)
    .map(({ id }) => id);

describe("the dashboards in turn", () => {
  it("mark only the entry whose turn it is, although its dashboard is there twice", () => {
    expect(now()).toEqual(["a"]);
    expect(now({ turn: { entryId: "c" } })).toEqual(["c"]);
    // Old news, while a change is saved.
    expect(now({ turn: { entryId: "gone" } })).toEqual([]);
    // A list that is just being stored, whose entries have no IDs yet.
    const list = LIST.map((entry) => ({ ...entry, id: undefined as never }));
    const isNew = displayWith({ turn: undefined }, { list });
    expect(listRows(isNew, ALL).some(({ isTurn }) => isTurn)).toBe(false);
  });

  it("mark none while a rule, a pause or nobody decides what is shown", () => {
    const isOff = displayWith({}, { automatic: false });
    expect(listRows(isOff, ALL).some(({ isTurn }) => isTurn)).toBe(false);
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
      ["An unknown dashboard (deleted, broken or new)", false],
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

  it("are counted in the overview, with the one whose turn it is", () => {
    const shown = (values: Partial<ScheduledDisplay>) =>
      shownText(displayWith(values), ALL, CLOCK);
    expect(shown({})).toBe(
      "List of 3 dashboards · Turn: The weather until 10:40"
    );
    expect(shown({ turn: { entryId: "gone" } })).toBe("List of 3 dashboards");
    // The display can have any picture, and Studio does not change it.
    const isOff = displayWith({ lastDashboardId: "day" }, { automatic: false });
    expect(shownText(isOff, ALL, CLOCK)).toBe("List of 3 dashboards");
    expect(shown({ running: RULE })).toBe("The day");
    expect(shown({ pause: { until: null }, lastDashboardId: "day" })).toBe(
      "The day"
    );
  });
});

describe("the pictures that the turns cost in a day", () => {
  const costOf = (
    entries: Array<[string, number | null]>,
    values: Partial<ScheduledDisplay> = {}
  ): string => {
    const list = entries.map(([dashboardId, minutes]) => ({
      dashboardId,
      minutes,
    }));
    return picturesText(list, displayWith(values), ALL, "en");
  };
  const TWO: Array<[string, number]> = [
    ["weather", 30],
    ["day", 10],
  ];

  it("are the changes in a whole round, as often as that fits in a day", () => {
    expect(costOf(TWO)).toContain("about 72 pictures a day");
    // The same one twice is one picture, also from the end of the list to its start.
    const twice: Array<[string, number]> = [
      ["weather", 10],
      ["day", 10],
      ["weather", 10],
      ["weather", 10],
    ];
    expect(costOf(twice)).toContain("about 72 pictures a day");
    const daily: [string, number] = ["weather", 1440];
    expect(costOf([daily, ["day", 1440]])).toContain("about 1 picture a day");
    expect(costOf([daily, ["day", 1500]])).toContain(
      "less than one picture a day"
    );
  });

  it("do not count what is passed over", () => {
    const passedOver: Array<[string, number | null]> = [
      ["half", 60],
      ["badge", null],
    ];
    expect(costOf([TWO[0], ...passedOver, TWO[1]])).toContain("about 72");
    expect(costOf([TWO[0], ...passedOver])).toBe("");
    expect(costOf(passedOver)).toBe("");
  });

  it("are not known if one stays, and cost nothing on a cable", () => {
    expect(costOf([TWO[0], ["day", null]])).toBe("");
    expect(costOf(TWO, { power: "external" })).toBe("");
    expect(costOf(TWO, { power: "unknown" })).toContain("about 72");
  });
});

describe("a dashboard that stays until a rule moves on", () => {
  const rule: DisplayRule = {
    id: "move",
    name: "Move",
    enabled: true,
    triggers: [{ trigger: "sun" }],
    show: { move: "next" },
    forMinutes: null,
    until: null,
    urgent: false,
  };
  const lacksOneWith = (...rules: StoredRule[]): boolean =>
    lacksMove("day", LIST, displayWith({ rules }), ALL);

  it("lacks a rule unless one goes to the next or the previous dashboard", () => {
    expect(lacksOneWith()).toBe(true);
    expect(lacksOneWith({ ...rule, show: { dashboardId: "day" } })).toBe(true);
    expect(lacksOneWith(rule)).toBe(false);
    expect(lacksOneWith({ ...rule, show: { move: "previous" } })).toBe(false);
  });

  it("lacks one if the rule is off or damaged, or if nothing can start it", () => {
    expect(lacksOneWith({ ...rule, enabled: false })).toBe(true);
    const damaged = { id: "x", name: null, problem: "invalid_rule" } as const;
    expect(lacksOneWith(damaged)).toBe(true);
    const problem = "invalid_trigger";
    expect(lacksOneWith({ ...rule, problem })).toBe(true);
    // Another one can still start it, unless that is turned off.
    const [sun] = rule.triggers;
    const two = { ...rule, triggers: [sun, { trigger: "time" }], problem };
    expect(lacksOneWith({ ...two, problem })).toBe(false);
    const off = [sun, { trigger: "time", enabled: false }];
    expect(lacksOneWith({ ...rule, triggers: off, problem })).toBe(true);
  });

  it("lacks nothing if it is passed over, or if no other one can be shown", () => {
    const lacks = (dashboardId: string, ids: string[]): boolean => {
      const list = ids.map((id) => ({ dashboardId: id, minutes: null }));
      return lacksMove(dashboardId, list, displayWith(), ALL);
    };
    expect(lacks("half", ["weather", "day", "half"])).toBe(false);
    expect(lacks("weather", ["weather", "half", "weather"])).toBe(false);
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
    // No other one can follow.
    expect(
      nextUpdateText(displayWith({}, { list: ONE_LEFT }), ALL, CLOCK)
    ).toBe(
      "When something in the dashboard changes. Longest interval: 1 hour."
    );
  });
});

describe("a dashboard that was sent or made while a list is in use", () => {
  it("never stops the list if it is one of it", () => {
    expect(changesToKeep(displayWith(), "day")).toEqual({ automatic: true });
    expect(replacedText(displayWith(), "day", TEXTS)).toBe("");
    expect(isKeptWith(displayWith(), "day")).toBe(true);
    expect(isKeptWith(displayWith({}, { automatic: false }), "day")).toBe(
      false
    );
  });

  it("takes the place of the whole list if it is another one, not of a usual one", () => {
    const changes = { dashboardId: "new", automatic: true };
    expect(changesToKeep(displayWith(), "new")).toEqual(changes);
    expect(replacedText(displayWith(), "new", TEXTS)).toBe("list of 3");
    expect(isKeptWith(displayWith(), "new")).toBe(false);
  });

  it("does not count a list that is only kept beside a usual dashboard", () => {
    const display = displayWith(
      { turn: undefined },
      { dashboardId: "weather" }
    );
    expect(changesToKeep(display, "day").dashboardId).toBe("day");
    expect(isKeptWith(display, "day")).toBe(false);
    expect(replacedText(display, "day", TEXTS)).toBe("The weather");
    expect(shownText(display, ALL, CLOCK)).toBe("The weather");
  });

  it("is followed by the list, without a promise which dashboard that will be", () => {
    const after = (sentId: string) =>
      afterSendText(displayWith(), sentId, true, ALL, CLOCK);
    expect(after("day")).toBe("The list goes on with the next update.");
    const isOne = displayWith({}, { list: ONE_LEFT });
    expect(afterSendText(isOne, "day", true, ALL, CLOCK)).toContain(
      "“The weather”, which returns"
    );
    expect(after("weather")).toBeUndefined();
  });
});

it("a display with a list hangs like the dashboard whose turn it is", () => {
  const turned = dashboard("weather");
  turned.display.rotation = 90;
  expect(hangingRotation(displayWith(), [dashboard("day"), turned])).toBe(90);
});
