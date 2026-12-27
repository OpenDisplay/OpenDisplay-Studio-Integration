import { describe, expect, it } from "vitest";
import {
  added,
  draftOf,
  isEdited,
  listProblem,
  moved,
  newDraft,
  removed,
  replacesList,
  rowProblem,
  sentList,
  withNews,
  withRow,
  withStored,
  type ListDraft,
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
const problemOf = (
  draft: ListDraft,
  key: string,
  display = displayWith()
): string =>
  rowProblem(
    draft.rows.find((row) => row.key === key)!,
    display,
    ALL,
    "en"
  );

describe("a new list", () => {
  const display = displayWith({ dashboardId: "Day", list: undefined });

  it("begins with the usual dashboard for 30 minutes, and is not stored alone", () => {
    const draft = newDraft(display, ALL, "k");
    expect(draft.rows).toEqual([
      { key: "k", dashboardId: "Day", amount: "30", unit: "minutes" },
    ]);
    expect(isEdited(draft)).toBe(false);
    expect(listProblem(draft)).toContain("at least 2 dashboards");
  });

  it("gets a dashboard that it does not have yet, and a time that is long enough", () => {
    const slow = { ...display.schedule!, minimumMinutes: 60 };
    const draft = newDraft({ ...display, schedule: slow }, ALL, "k");
    const two = added(draft, { ...display, schedule: slow }, ALL, "l");
    expect(sentList(two, display)).toEqual([
      { dashboardId: "Day", minutes: 60 },
      { dashboardId: "Weather", minutes: 60 },
    ]);
  });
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
    expect(isEdited(withRow(hour, "a", typed))).toBe(false);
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
    expect(problemOf(draft, "a")).toContain(text);
    expect(sentList(draft, displayWith())).toBeUndefined();
  });

  it("names a time that is shorter than the shortest interval, but not an equal one", () => {
    const ten = withRow(draftOf(LIST), "a", { amount: "10", unit: "minutes" });
    expect(problemOf(ten, "a")).toBe(
      "Weather: 10 minutes is shorter than the shortest interval of this display, 15 minutes. Choose a longer time."
    );
    expect(problemOf(ten, "a", displayWith({ minimumMinutes: 10 }))).toBe("");
  });

  it("can keep a dashboard that became a draft, but not get one", () => {
    const list = [{ ...LIST[0], dashboardId: "Half" }, LIST[1]];
    expect(problemOf(draftOf(list), "a", displayWith({ list }))).toBe("");
    const change = (dashboardId: string) =>
      problemOf(withRow(draftOf(LIST), "a", { dashboardId }), "a");
    expect(change("Half")).toContain("is a draft");
    expect(change("Badge")).toContain("another size");
    expect(change("Gone")).toContain("deleted or is broken");
  });
});

describe("news of a list", () => {
  const news = [LIST[1], LIST[0]];

  it("are taken over as long as nothing was changed here", () => {
    const followed = withNews(draftOf(LIST), displayWith({ list: news }));
    expect(followed.rows.map(({ key }) => key)).toEqual(["b", "a"]);
    const edited = removed(draftOf(LIST), "a");
    expect(withNews(edited, displayWith({ list: news }))).toBe(edited);
    expect(replacesList(edited, displayWith({ list: news }))).toBe(true);
    expect(replacesList(edited, displayWith())).toBe(false);
    // Somebody chose a single dashboard, and saving brings the list back.
    const single = displayWith({ dashboardId: "Day" });
    expect(replacesList(draftOf(LIST), single)).toBe(true);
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
    expect(isEdited(adopted)).toBe(true);
    expect(isEdited(withStored(start, stored, keys))).toBe(false);
    expect(replacesList(adopted, display)).toBe(false);
  });
});
