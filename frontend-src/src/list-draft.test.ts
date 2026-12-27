import { describe, expect, it } from "vitest";
import {
  added,
  allowing,
  answersTo,
  asSaved,
  changesOf,
  draftOf,
  hasNews,
  isEdited,
  listProblem,
  moved,
  newDraft,
  removed,
  replacesChange,
  rowProblems,
  sentList,
  withNews,
  withoutOldInterval,
  withRow,
  withStored,
  type ListDraft,
  type RowProblems,
} from "./list-draft";
import { NO_SCHEDULE } from "./display-schedules";
import { dashboardWith } from "./test-support";
import type { Dashboard, ListEntry, ScheduledDisplay } from "./types";

const dashboard = (
  id: string,
  values: Partial<Dashboard> = {},
  width = 800
): Dashboard => {
  const base = dashboardWith();
  const display = { ...base.display, deviceId: null, width, height: 480 };
  return { ...base, id, name: id, status: "ready", display, ...values };
};
const ALL = [
  dashboard("Weather"),
  dashboard("Day"),
  dashboard("Half", { status: "draft" }),
  dashboard("Badge", {}, 296),
];
const LIST: ListEntry[] = [
  { id: "a", dashboardId: "Weather", minutes: 30 },
  { id: "b", dashboardId: "Day", minutes: 120 },
  { id: "c", dashboardId: "Weather", minutes: null },
];
const displayWith = (
  schedule: Partial<NonNullable<ScheduledDisplay["schedule"]>> = {},
  values: Partial<ScheduledDisplay> = {}
): ScheduledDisplay => ({
  deviceId: "hall",
  name: "Hall",
  isLoaded: true,
  width: 800,
  height: 480,
  power: "battery",
  battery: null,
  schedule: { ...NO_SCHEDULE, automatic: true, list: LIST, ...schedule },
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
const problemsOf = (
  draft: ListDraft,
  key: string,
  display = displayWith()
): RowProblems =>
  rowProblems(
    draft.rows.find((row) => row.key === key)!,
    display,
    ALL,
    "en"
  );

describe("a new list", () => {
  const display = displayWith({ dashboardId: "Day", list: undefined });

  it("begins with the usual dashboard for 30 minutes, and is not stored alone", () => {
    const draft = newDraft(display, ALL);
    expect(draft.rows).toEqual([
      { key: "first", dashboardId: "Day", amount: "30", unit: "minutes" },
    ]);
    expect(isEdited(draft, display)).toBe(false);
    expect(listProblem(draft)).toContain("at least 2 dashboards");
  });

  it("gets a dashboard that it does not have yet, and a time that is long enough", () => {
    const slow = { ...display.schedule!, minimumMinutes: 60 };
    const draft = newDraft({ ...display, schedule: slow }, ALL);
    const two = added(draft, { ...display, schedule: slow }, ALL, "l");
    expect(sentList(two, display)).toEqual([
      { dashboardId: "Day", minutes: 60 },
      { dashboardId: "Weather", minutes: 60 },
    ]);
  });
});

it("a stored list that is too long has to get shorter", () => {
  const entries = Array.from({ length: 21 }, (_, place) => ({
    ...LIST[0],
    id: String(place),
  }));
  expect(listProblem(draftOf(entries))).toContain("Remove some");
  expect(listProblem(draftOf(entries.slice(1)))).toBe("");
});

describe("the entries of an edited list", () => {
  it("keep their IDs with another time or place, and another dashboard is a new one", () => {
    const later = withRow(draftOf(LIST), "b", {
      amount: "45",
      unit: "minutes",
    });
    const other = withRow(moved(later, "b", -1), "c", { dashboardId: "Day" });
    expect(sentList(other, displayWith())).toEqual([
      { id: "b", dashboardId: "Day", minutes: 45 },
      { id: "a", dashboardId: "Weather", minutes: 30 },
      { dashboardId: "Day", minutes: null },
    ]);
    // The first dashboard again is the entry that is there.
    const back = withRow(other, "c", { dashboardId: "Weather" });
    expect(sentList(back, displayWith())?.[2]).toHaveProperty("id", "c");
  });

  it("are sent without an ID that is gone, or an unanswered save never counts as stored", () => {
    const display = displayWith({ list: LIST.slice(1) });
    expect(sentList(draftOf(LIST), display)?.map(({ id }) => id)).toEqual([
      undefined,
      "b",
      "c",
    ]);
  });

  it("are the same with 60 minutes and with 1 hour", () => {
    const hour = draftOf([{ ...LIST[0], minutes: 60 }, LIST[1]]);
    const typed = { amount: "60", unit: "minutes" } as const;
    expect(isEdited(withRow(hour, "a", typed), displayWith())).toBe(false);
  });
});

describe("a row", () => {
  it.each([
    ["", "minutes", "from 1 to 10,080"],
    ["0", "minutes", "from 1 to 10,080"],
    ["1.5", "minutes", "from 1 to 10,080"],
    ["10081", "minutes", "from 1 to 10,080"],
    ["169", "hours", "from 1 to 168"],
  ] as const)("says what is wrong with %j %s", (amount, unit, text) => {
    const draft = withRow(draftOf(LIST), "a", { amount, unit });
    expect(problemsOf(draft, "a").time).toContain(text);
    expect(sentList(draft, displayWith())).toBeUndefined();
  });

  it("names a time that is shorter than the shortest interval, but not an equal one", () => {
    const ten = withRow(draftOf(LIST), "a", { amount: "10", unit: "minutes" });
    expect(problemsOf(ten, "a").time).toBe(
      "Weather: 10 minutes is shorter than the shortest interval of this display, 15 minutes."
    );
    expect(problemsOf(ten, "a", displayWith({ minimumMinutes: 10 })).time).toBe(
      ""
    );
  });

  it("can keep a dashboard that became a draft, but not get one", () => {
    const list = [{ ...LIST[0], dashboardId: "Half" }, LIST[1]];
    expect(
      problemsOf(draftOf(list), "a", displayWith({ list })).dashboard
    ).toBe("");
    const change = (dashboardId: string) =>
      problemsOf(withRow(draftOf(LIST), "a", { dashboardId }), "a").dashboard;
    expect(change("Half")).toContain("is a draft");
    expect(change("Badge")).toContain("another size");
    expect(change("Gone")).toContain("not known here");
  });
});

describe("the two answers to a turn that is too short", () => {
  const typed = (draft: ListDraft, key: string, amount: string) =>
    withRow(draft, key, { amount, unit: "minutes" });
  const short = typed(typed(draftOf(LIST), "a", "13"), "b", "7");
  const allowed = allowing(short, displayWith(), 5);

  it("are an interval for all of them that can be chosen, and a time for the one", () => {
    // 7 minutes are no choice, so the next lower one is offered in both rows.
    for (const key of ["a", "b"]) {
      expect(answersTo(short, key, displayWith())).toMatchObject({
        interval: 5,
        minutes: 15,
      });
    }
    expect(answersTo(draftOf(LIST), "a", displayWith())).toBeUndefined();
    expect(
      answersTo(typed(short, "a", ""), "a", displayWith())
    ).toBeUndefined();
    const { row } = answersTo(short, "a", displayWith())!;
    const longer = withRow(short, "a", row);
    expect(problemsOf(longer, "a").time).toBe("");
    expect(problemsOf(longer, "b").time).not.toBe("");
  });

  it("change the interval only with the list, and only until no turn needs it", () => {
    const display = displayWith();
    const saved = asSaved(allowed, display);
    expect(problemsOf(allowed, "b", saved).time).toBe("");
    expect(changesOf(allowed, display)).toHaveProperty("minimumMinutes", 5);
    // A number that is being typed anew does not take it back.
    const typing = withoutOldInterval(
      typed(typed(allowed, "a", "20"), "b", ""),
      display
    );
    expect(changesOf(typed(typing, "b", "12"), display)?.minimumMinutes).toBe(
      5
    );
    // Once all are long enough it is over, also for a turn that gets too short later.
    const longer = withoutOldInterval(typed(typing, "b", "20"), display);
    const later = typed(longer, "a", "12");
    expect(changesOf(later, display)).not.toHaveProperty("minimumMinutes");
    expect(problemsOf(later, "a", asSaved(later, display)).time).not.toBe("");
  });

  it("are given anew once somebody else changed the interval", () => {
    for (const minimumMinutes of [2, 60]) {
      const others = displayWith({ minimumMinutes });
      const draft = withoutOldInterval(allowed, others);
      expect(changesOf(draft, others)).not.toHaveProperty("minimumMinutes");
      // Also if it is changed back.
      expect(changesOf(draft, displayWith())).not.toHaveProperty(
        "minimumMinutes"
      );
    }
  });

  it("can be saved for a stored list that nobody edited", () => {
    const slow = displayWith({ minimumMinutes: 60 });
    const draft = allowing(draftOf(LIST), slow, 30);
    expect(hasNews(draftOf(LIST), slow)).toBe(false);
    expect(hasNews(draft, slow)).toBe(true);
    expect(isEdited(draft, slow)).toBe(true);
    expect(isEdited(draft, displayWith({ minimumMinutes: 30 }))).toBe(false);
  });
});

describe("news of a list", () => {
  const news = [LIST[1], LIST[0]];

  it("are taken over as long as nothing was changed here", () => {
    const followed = withNews(draftOf(LIST), displayWith({ list: news }), ALL);
    expect(followed.rows.map(({ key }) => key)).toEqual(["b", "a"]);
    const edited = removed(draftOf(LIST), "a");
    expect(withNews(edited, displayWith({ list: news }), ALL)).toBe(edited);
    expect(replacesChange(edited, displayWith({ list: news }))).toBe(true);
    expect(replacesChange(edited, displayWith())).toBe(false);
    // Somebody chose a single dashboard, and saving brings the list back.
    const single = displayWith({ dashboardId: "Day" });
    expect(replacesChange(edited, single)).toBe(true);
  });

  it("of the usual dashboard are followed too, or named before it is replaced", () => {
    const withUsual = (dashboardId: string, list?: ListEntry[]) =>
      displayWith({ dashboardId, list });
    const start = newDraft(withUsual("Day"), ALL);
    const followed = withNews(start, withUsual("Weather"), ALL);
    expect(followed.rows[0].dashboardId).toBe("Weather");
    expect(replacesChange(followed, withUsual("Weather"))).toBe(false);

    const typed = withRow(start, "first", { amount: "45" });
    expect(withNews(typed, withUsual("Weather"), ALL)).toBe(typed);
    expect(replacesChange(typed, withUsual("Day"))).toBe(false);
    expect(replacesChange(typed, withUsual("Weather"))).toBe(true);
    // The same with a list that is only kept.
    const kept = removed(draftOf(LIST, "Day"), "a");
    expect(replacesChange(kept, withUsual("Day", LIST))).toBe(false);
    expect(replacesChange(kept, withUsual("Weather", LIST))).toBe(true);
  });

  it("give the rows that were stored their IDs, also after others were moved", () => {
    const start = added(draftOf(LIST), displayWith(), ALL, "new");
    const keys = start.rows.map(({ key }) => key);
    const stored = [...LIST, { id: "d", dashboardId: "Weather", minutes: 30 }];
    const display = displayWith({ list: stored });
    const later = moved(start, "new", -1);
    const adopted = withStored(later, stored, keys);
    expect(sentList(adopted, display)?.map(({ id }) => id)).toEqual([
      "a",
      "b",
      "d",
      "c",
    ]);
    expect(isEdited(adopted, display)).toBe(true);
    expect(isEdited(withStored(start, stored, keys), display)).toBe(false);
    expect(replacesChange(adopted, display)).toBe(false);
  });
});
