import { describe, expect, it } from "vitest";
import { choicesHelp } from "./display-schedules";
import {
  editedRule,
  hasEndAnyway,
  isComplete,
  isEdited,
  isEndLost,
  newRule,
  replacedKeys,
  replacesChange,
  rebased,
  ruleChoices,
  shownBy,
  typedEnd,
  withEdit,
  withEnd,
  withShow,
  withSuggestedName,
  type RuleDraft,
} from "./rule-draft";
import { dashboardWith } from "./test-support";
import type {
  Dashboard,
  DisplayRule,
  DisplaySchedule,
  RuleProblem,
  ScheduledDisplay,
  StoredRule,
} from "./types";

const RULE: DisplayRule = {
  id: "laundry-rule",
  name: "Washing machine",
  enabled: true,
  triggers: [{ trigger: "state", entity_id: "sensor.washer" }],
  show: { dashboardId: "laundry" },
  forMinutes: 10,
  until: null,
  urgent: false,
};
type Told = Extract<StoredRule, DisplayRule>;
const named = (value: string) => withEdit({}, RULE, "name", value);

const dashboard = (id: string, values: Partial<Dashboard> = {}): Dashboard => ({
  ...dashboardWith(),
  id,
  name: `The ${id}`,
  status: "ready",
  ...values,
});
const NO_SCHEDULE: DisplaySchedule = {
  dashboardId: null,
  automatic: false,
  minimumMinutes: null,
  longestMinutes: null,
  quietHours: null,
};
const { width, height } = dashboardWith().display;
const hall = (values: Partial<ScheduledDisplay> = {}): ScheduledDisplay =>
  ({
    deviceId: "hall",
    width,
    height,
    dashboard: null,
    schedule: { ...NO_SCHEDULE, dashboardId: "weather" },
    ...values,
  }) as ScheduledDisplay;

describe("a rule with what the user changed", () => {
  it("keeps everything that somebody else changed and the user did not", () => {
    const show = { dashboardId: "weather" };
    const draft = withEdit(named(" Laundry "), RULE, "show", show);
    const other = {
      ...RULE,
      enabled: false,
      triggers: [{ trigger: "time", at: "08:00" }],
      forMinutes: null,
      until: "09:00",
      urgent: true,
    };

    expect(replacesChange(other, draft)).toBe(false);
    const told: Told = { ...other, problem: "too_often" };
    expect(editedRule(told, draft)).toEqual({
      ...other,
      name: "Laundry",
      show,
    });
  });

  it("is not changed once it is as before again, or only has spaces around", () => {
    expect(isEdited(RULE, named("Laundry"))).toBe(true);
    expect(isEdited(RULE, named("Washing machine "))).toBe(false);
    const draft = withEdit(named("Laundry"), RULE, "name", RULE.name);
    expect(draft).toEqual({});
  });

  it("says when it takes back a change of somebody else", () => {
    const draft = withEdit(named("Laund"), RULE, "name", "Laundry");
    expect(replacesChange(RULE, draft)).toBe(false);
    expect(replacedKeys({ ...RULE, name: "Washer" }, draft)).toEqual(["name"]);
    // The other one had the same idea.
    expect(replacesChange({ ...RULE, name: "Laundry" }, draft)).toBe(false);
  });

  it("compares the name as it would be stored", () => {
    const told = { ...RULE, name: "Laundry" };
    expect(replacesChange(told, named("Laundry "))).toBe(false);
  });

  it("keeps a value that was taken back while a save may have changed it", () => {
    const sent = named("Laundry");
    const draft = withEdit(sent, RULE, "name", RULE.name, true);
    const stored = { ...RULE, name: "Laundry" };
    expect(editedRule(stored, draft).name).toBe(RULE.name);
    expect(isEdited(stored, draft)).toBe(true);
    // The other name was the user's own, and nobody else's.
    expect(replacesChange(stored, rebased(draft, stored))).toBe(false);
  });

  it.each([undefined, null, "next", {}, { move: "sideways" }])(
    "keeps what only a newer Studio knows when it gets another name: %j",
    (show) => {
      const newer = { ...RULE, show: show as DisplayRule["show"] };
      const draft = withEdit({}, newer, "name", "Laundry");
      expect(shownBy(newer)).toBeUndefined();
      expect(editedRule(newer, draft)).toEqual({ ...newer, name: "Laundry" });
    }
  );

  it("has another end, and shows it at once only without one", () => {
    const stays = { kind: "stays", minutes: "10", time: "18:00" } as const;
    const lasting = withEnd({}, RULE, { ...stays, kind: "until" });
    const both = withEdit(lasting, RULE, "urgent", true);
    expect(editedRule(RULE, both)).toEqual({
      ...RULE,
      forMinutes: null,
      until: "18:00",
    });
    const staying = withEnd(both, RULE, stays);
    expect(editedRule(RULE, staying)).toEqual({
      ...RULE,
      forMinutes: null,
      urgent: true,
    });
    expect(replacesChange({ ...RULE, forMinutes: 5 }, staying)).toBe(true);
    // A rule that moves a list has no end.
    const move = { ...RULE, show: { move: "next" }, forMinutes: null } as const;
    expect(editedRule(move, lasting)).toEqual(move);
    expect(isEdited(move, lasting)).toBe(true);
    expect(isEndLost(move, lasting)).toBe(true);
    expect(isEndLost(RULE, lasting)).toBe(false);
  });

  it("is changed while its end is not complete, and not once it is as before", () => {
    const end = { kind: "for", minutes: "", time: "18:00" } as const;
    const draft = withEnd({}, RULE, end);
    expect(isEdited(RULE, draft)).toBe(true);
    // What was typed for another end does not count, but is there again later.
    const again = { ...end, minutes: "10", time: "07:00" };
    const unchanged = withEnd(draft, RULE, again);
    expect(isEdited(RULE, unchanged)).toBe(false);
    expect(typedEnd(RULE, unchanged)).toEqual(again);
    const other = { ...RULE, forMinutes: 30 };
    expect(typedEnd(other, unchanged)).toEqual({ ...again, minutes: "30" });
    expect(replacesChange(other, unchanged)).toBe(false);
  });

  it("keeps “at once” when somebody else gives the rule an end", () => {
    const stays = { ...RULE, forMinutes: null };
    const draft = withEdit({}, stays, "urgent", true);
    expect(hasEndAnyway(stays, draft)).toBe(false);
    expect(hasEndAnyway(RULE, draft)).toBe(true);
    expect(editedRule(RULE, draft)).toEqual({ ...RULE, urgent: true });
    // Whoever chose an end does not see that setting.
    const end = { kind: "for", minutes: "10", time: "18:00" } as const;
    const lasting = withEnd(draft, stays, end);
    expect(hasEndAnyway(stays, lasting)).toBe(false);
    expect(isEdited(RULE, lasting)).toBe(false);
  });

  it("goes on from the first value while the user types on", () => {
    const other = { ...RULE, name: "Washer" };
    const draft = withEdit(named("Laund"), other, "name", "Laundry");
    expect(replacesChange(other, draft)).toBe(true);
  });
});

describe("a rule that goes to the next dashboard of a list", () => {
  const next = { move: "next" } as const;
  const end = { kind: "for", minutes: "20", time: "18:00" } as const;

  it("has no end, and what was typed comes back with another dashboard", () => {
    const draft = withShow(withEnd({}, RULE, end), RULE, next);
    expect(editedRule(RULE, draft)).toEqual({
      ...RULE,
      show: next,
      forMinutes: null,
    });
    expect(typedEnd(RULE, draft)).toBeUndefined();
    // The user chose that, and nobody else did.
    expect(isEndLost(RULE, draft)).toBe(false);
    const back = withShow(draft, RULE, { dashboardId: "weather" });
    expect(editedRule(RULE, back).forMinutes).toBe(20);
  });

  it("is as before once that is chosen again after an end was typed", () => {
    const told = { ...RULE, show: next, forMinutes: null };
    const shows = withShow({}, told, { dashboardId: "weather" });
    const again = withShow(withEnd(shows, told, end), told, next);
    expect(isEndLost(told, again)).toBe(false);
    expect(isEdited(told, again)).toBe(false);
    // So what somebody else chooses later is followed.
    const news: DisplayRule = { ...told, show: { move: "previous" } };
    expect(isEdited(news, again)).toBe(false);
    expect(replacedKeys(news, again)).toEqual([]);
    const weather = withShow(again, told, { dashboardId: "weather" });
    expect(editedRule(told, weather).forMinutes).toBe(20);
  });

  it("says when saving removes an end that somebody else changed meanwhile", () => {
    const longer = { ...RULE, forMinutes: 30 };
    const draft = withShow({}, RULE, next);
    expect(replacedKeys(RULE, draft)).toEqual([]);
    expect(replacedKeys(longer, draft)).toEqual(["end"]);
    const other = withShow(draft, longer, { move: "previous" });
    expect(replacedKeys(longer, other)).toEqual(["end"]);
    expect(replacedKeys(longer, rebased(draft, longer))).toEqual([]);
    // With the stored dashboard again nothing is removed.
    expect(withShow(other, longer, RULE.show)).toEqual({});
    // An end that was typed here is no less replaced.
    const typed = withShow(withEnd({}, RULE, end), RULE, next);
    expect(replacedKeys(longer, typed)).toEqual(["end"]);
    const back = withShow(typed, longer, { dashboardId: "weather" });
    expect(replacedKeys(longer, back)).toEqual(["end"]);
  });
});

describe("what starts a rule", () => {
  const time = { trigger: "time", at: "18:00" };

  it("is merged like everything else, whatever the order of its keys", () => {
    const [trigger] = RULE.triggers;
    const turned = Object.fromEntries(Object.entries(trigger).reverse());
    expect(withEdit({}, RULE, "triggers", [turned])).toEqual({});
    const draft = withEdit({}, RULE, "triggers", [time]);
    expect(isEdited(RULE, draft)).toBe(true);
    const other = { ...RULE, name: "Washer", triggers: [{ trigger: "sun" }] };
    expect(editedRule(other, draft)).toEqual({ ...other, triggers: [time] });
    expect(replacedKeys(other, draft)).toEqual(["triggers"]);
    expect(replacesChange(other, rebased(draft, other))).toBe(false);
  });

  it("is checked only if it was changed, because the backend takes the rest", () => {
    const off = [{ ...time, enabled: false }];
    const stored = { ...RULE, triggers: off };
    expect(isComplete(stored, withEdit({}, stored, "name", "Old"))).toBe(true);
    expect(isComplete(RULE, withEdit({}, RULE, "triggers", off))).toBe(false);
    expect(isComplete(RULE, withEdit({}, RULE, "triggers", []))).toBe(false);
  });
});

describe("a new rule", () => {
  const all = [dashboard("weather"), dashboard("laundry")];

  it("needs only what starts it, and is named after what it shows", () => {
    const blank = newRule("new", hall(), all);
    // The usual one is shown anyway.
    expect(blank.show).toEqual({ dashboardId: "laundry" });
    const filled = (draft: RuleDraft) =>
      withSuggestedName(blank, draft, hall(), all);
    const nameWith = (draft: RuleDraft) =>
      editedRule(blank, filled(draft)).name;
    expect(nameWith({})).toBe("The laundry");
    const usual = withEdit({}, blank, "show", { dashboardId: null });
    expect(nameWith(usual)).toBe("The usual dashboard");
    const previous = withEdit({}, blank, "show", { move: "previous" });
    expect(nameWith(previous)).toBe("The previous dashboard of the list");

    expect(isEdited(blank, {})).toBe(false);
    expect(isComplete(blank, filled({}))).toBe(false);
    const sun = withEdit({}, blank, "triggers", [{ trigger: "sun" }]);
    expect(isComplete(blank, filled(sun))).toBe(true);
  });

  it("does not show the dashboard of a list whose turn it is, if another fits", () => {
    const now = dashboard("weather");
    const usual = { id: now.id, name: now.name, state: "ready" } as const;
    const list = [{ id: "1", dashboardId: now.id, minutes: 5 }];
    const schedule: DisplaySchedule = { ...NO_SCHEDULE, list };
    const display = hall({ schedule, dashboard: usual });
    const start = (all: Dashboard[]) => newRule("new", display, all).show;
    expect(start([now, dashboard("laundry")])).toEqual({
      dashboardId: "laundry",
    });
    expect(start([now])).toEqual({ dashboardId: null });
  });

  it("shows the usual dashboard if there is no other", () => {
    const { show } = newRule("new", hall(), [dashboard("weather")]);
    expect(show).toEqual({ dashboardId: null });
  });
});

describe("the dashboards that a rule can show", () => {
  const all = [
    dashboard("laundry"),
    dashboard("weather"),
    dashboard("draft", { status: "draft" }),
  ];
  const labels = (
    told: Partial<DisplayRule> & { problem?: RuleProblem },
    display = hall(),
    dashboards = all
  ) =>
    ruleChoices({ ...RULE, ...told }, {}, display, dashboards).map(
      ({ label }) => label
    );

  it("are the usual one and those that are ready and fit", () => {
    expect(labels({})).toEqual([
      "The usual dashboard",
      "The laundry",
      "The weather",
    ]);
  });

  it("have the usual one only if there is one, or if the rule shows it", () => {
    const none = hall({ schedule: null });
    expect(labels({}, none)).not.toContain("The usual dashboard");
    const back = { show: { dashboardId: null } };
    expect(labels(back, none)).toContain("The usual dashboard");
    const list = [{ id: "1", dashboardId: "weather", minutes: 5 }];
    const schedule: DisplaySchedule = { ...NO_SCHEDULE, list };
    expect(labels({}, hall({ schedule }))).toEqual([
      "The usual dashboard",
      "The next dashboard of the list",
      "The previous dashboard of the list",
      "The laundry",
      "The weather",
    ]);
  });

  it("have a step without a list only if the rule does that already", () => {
    const moves = labels({ show: { move: "next" } });
    expect(moves).toContain("The next dashboard of the list");
    expect(moves).not.toContain("The previous dashboard of the list");
  });

  it.each<[RuleProblem, string, string]>([
    ["dashboard_unknown", "gone", "A deleted dashboard"],
    ["dashboard_draft", "draft", "The draft (draft)"],
    ["dashboard_broken", "gone", "A dashboard (broken)"],
    // The problem that is told can be another one.
    ["trigger_missing", "gone", "A dashboard"],
  ])("have the one of the rule with %s", (problem, dashboardId, label) => {
    expect(labels({ show: { dashboardId }, problem })).toContain(label);
  });

  it("still have the one that was just chosen and is a draft meanwhile", () => {
    const draft = withEdit({}, RULE, "show", { dashboardId: "draft" });
    const shown = ruleChoices(RULE, draft, hall(), all).map(
      ({ value }) => value
    );
    expect(shown).toEqual(
      [null, "draft", "laundry", "weather"].map((dashboardId) => ({
        dashboardId,
      }))
    );
  });

  it("are explained if one is missing", () => {
    expect(choicesHelp(hall(), all)).toBe("");
    expect(choicesHelp(hall({ width: null }), all)).toMatch(
      /reach the display/
    );
    expect(choicesHelp(hall(), [])).toMatch(/^No dashboard fits/);
  });
});
