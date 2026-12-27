import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  back,
  DAY,
  details,
  KEPT,
  loseSecondAnswer,
  NOW,
  openDisplays,
  row,
  WEATHER,
} from "./displays-helpers";
import {
  callCount,
  changeDisplay,
  changeHealth,
  finishCommands,
  lastCall,
  onCommand,
  setLastSends,
} from "./helpers";

/** The rules of a display in its details: what they do, what is wrong and which one runs. */

const SET = "opendisplay_studio/set_display_rule";
const TURN = "opendisplay_studio/turn_display_rule";
const DELETE = "opendisplay_studio/delete_display_rule";
const END = "opendisplay_studio/end_display_rules";
const NO_ANSWER = "No answer came, so Studio does not know";

const LAUNDRY = {
  id: "rule-laundry",
  name: "Washing machine",
  enabled: true,
  triggers: [{ trigger: "state", entity_id: "sensor.washer", to: "done" }],
  show: { dashboardId: "weather" as string | null },
  forMinutes: 10 as number | null,
  until: null as string | null,
  urgent: false,
};
const MORNING = {
  ...LAUNDRY,
  id: "rule-morning",
  name: "Morning",
  forMinutes: null,
  until: "09:00",
};
const DAMAGED = { id: "damaged-1", name: null, problem: "invalid_rule" };
/** With an area that can be tapped. */
const TOUCHED = {
  ...WEATHER,
  items: [
    {
      id: "lamp",
      name: "Lamp",
      kind: "container",
      locked: false,
      hidden: false,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      children: [],
      touch: { name: "Lamp" },
    },
  ],
};
/** The two OpenDisplay integrations have other words for a press. */
const UP = {
  entityId: "event.hallway_up",
  name: "Up",
  pressType: "press_start",
};
const DOWN = {
  entityId: "event.hallway_down",
  name: "Down",
  pressType: "button_up",
};
const RUNNING = {
  kind: "rule",
  ruleId: LAUNDRY.id,
  dashboardId: "weather",
  endsAt: "2026-12-24T18:30:00+00:00",
};

const section = (page: Page): Locator => page.locator("ods-display-rules");
const rule = (page: Page, name: string): Locator =>
  section(page).getByRole("listitem").filter({ hasText: name });
const turn = (page: Page, name: string): Locator =>
  section(page).getByRole("switch", { name, exact: true });
const remove = (page: Page, name: string): Locator =>
  section(page).getByRole("button", { name: `Delete: ${name}` });
const question = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Delete this rule?" });
const state = (page: Page): Locator => section(page).getByRole("status");
const edit = (page: Page, name: string): Locator =>
  section(page).getByRole("button", { name: `Edit: ${name}`, exact: true });
const editor = (page: Page): Locator => page.locator("ods-rule-page");
const pageTitle = (page: Page): Locator =>
  editor(page).getByRole("heading", { name: "Edit rule" });
const shown = (page: Page): Locator =>
  editor(page).getByRole("combobox", { name: "What it shows" });
const nameField = (page: Page): Locator =>
  editor(page).getByRole("textbox", { name: "Name" });
const howLong = (page: Page): Locator =>
  editor(page).getByRole("combobox", { name: "How long" });
const minutes = (page: Page): Locator =>
  editor(page).getByRole("spinbutton", { name: "Minutes" });
const atOnce = (page: Page): Locator =>
  editor(page).getByRole("switch", { name: "Show at once" });
/** The stand-in for the picker of Home Assistant is in it. */
const starts = (page: Page): Locator =>
  editor(page).getByRole("group", { name: "What starts it" });
const startTime = (page: Page): Locator =>
  starts(page).getByLabel("Time", { exact: true });
const press = (page: Page, name: string) =>
  starts(page).getByRole("button", { name }).last().click();
const atTime = (page: Page): Locator =>
  starts(page).getByRole("button", { name: "At a time" });
const onButton = (page: Page): Locator =>
  starts(page).getByRole("button", { name: "A button on this display" });
const onArea = (page: Page): Locator =>
  starts(page).getByRole("button", { name: "A touch area" });
const bySwipe = (page: Page): Locator =>
  starts(page).getByRole("button", { name: "A swipe" });
/** One of several buttons of the display. */
const choice = (page: Page, name: string | RegExp): Locator =>
  page.locator("ods-popover").getByRole("button", { name });
const add = (page: Page): Locator =>
  section(page).getByRole("button", { name: "Add a rule" });
const save = (page: Page): Locator =>
  editor(page).locator("ha-button", { hasText: /^\s*Sav/ });
const end = (page: Page): Locator =>
  section(page).getByRole("button", { name: "Show the usual dashboard" });
const title = (page: Page): Locator =>
  section(page).getByRole("heading", { name: "Rules" });

const setRules = (page: Page, rules: object[], more: object = {}) =>
  changeDisplay(page, "hallway", { rules, ...more });
const openRules = async (
  page: Page,
  rules: object[] = [LAUNDRY, MORNING],
  more: object = {}
) => {
  await openDisplays(page);
  await setRules(page, rules, { schedule: KEPT, ...more });
  await expect(title(page)).toBeVisible();
};

test("a rule can be added only with a usual dashboard and up to 20 of them", async ({
  page,
}) => {
  await openDisplays(page);
  await expect(title(page)).toBeVisible();
  await expect(section(page)).toContainText("has no usual dashboard yet");
  await expect(add(page)).toHaveCount(0);

  const twenty = Array.from({ length: 20 }, (_, index) => ({
    ...MORNING,
    id: `rule-${index}`,
    name: `Rule ${index}`,
  }));
  await setRules(page, twenty, { schedule: KEPT });
  await expect(add(page)).toHaveAccessibleDescription(
    "A display can have at most 20 rules. Delete one of them first."
  );
  await add(page).click({ force: true });
  await expect(editor(page)).toHaveCount(0);

  await setRules(page, []);
  await expect(section(page)).toContainText("For example: show Morning");
  await add(page).click();
  await expect(editor(page)).toBeVisible();
  // Another panel takes the last place meanwhile.
  await press(page, "Add time");
  await startTime(page).fill("18:00");
  await onCommand(page, SET, { code: "too_many_rules" });
  await save(page).click();
  await expect(editor(page).getByRole("alert")).toContainText(
    "at most 20 rules"
  );
  await expect(startTime(page)).toHaveValue("18:00");
  // Somebody else takes the usual dashboard away meanwhile.
  await setRules(page, [], { schedule: { ...KEPT, dashboardId: null } });
  await expect(editor(page).getByRole("alert").first()).toContainText(
    "has no usual dashboard yet"
  );
});

test("each rule says what it does", async ({ page }) => {
  await openRules(page, [
    LAUNDRY,
    MORNING,
    { ...LAUNDRY, id: "3", name: "Night", forMinutes: null },
    {
      ...LAUNDRY,
      id: "4",
      name: "Back",
      show: { dashboardId: null },
      triggers: [{ trigger: "time", at: "07:00:00" }],
    },
    { ...LAUNDRY, id: "5", name: "Newer", show: { move: "sideways" } },
  ]);

  await expect(section(page).getByRole("listitem")).toHaveCount(5);
  for (const [name, text] of [
    ["Washing machine", "Shows Weather for 10 minutes"],
    ["Morning", "Shows Weather until 09:00"],
    ["Night", "Shows Weather until something else changes it"],
    ["Back", "Goes back to the usual dashboard for 10 minutes"],
    ["Newer", "Changes what the display shows"],
  ]) {
    await expect(rule(page, name)).toContainText(text);
    await expect(turn(page, name)).toBeChecked();
  }
  await expect(rule(page, "Back")).toContainText("Started by: 07:00");
  await expect(rule(page, "Night")).toContainText(
    "Started by: something in Home Assistant"
  );
});

test("a rule is turned off and on, also with the keyboard", async ({
  page,
}) => {
  const told = { ...LAUNDRY, problem: "too_often", problemText: "x" };
  await openRules(page, [
    { ...told, ignoredUntil: "2026-12-24T18:40:00+00:00" },
    MORNING,
  ]);
  await turn(page, "Washing machine").click();
  await expect(turn(page, "Washing machine")).not.toBeChecked();
  // Nothing else goes back, so it cannot undo what somebody else changes.
  expect(await lastCall(page, TURN)).toEqual({
    type: TURN,
    device_id: "hallway",
    rule_id: LAUNDRY.id,
    enabled: false,
  });
  await expect(turn(page, "Morning")).toBeChecked();

  await expect(turn(page, "Washing machine")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(turn(page, "Washing machine")).toBeChecked();
  await expect(turn(page, "Washing machine")).toBeFocused();
  expect(await lastCall(page, TURN)).toMatchObject({ enabled: true });
});

test("the last of two quick turns wins", async ({ page }) => {
  await openRules(page);
  await onCommand(page, TURN, "wait");
  await turn(page, "Morning").click();
  await expect(turn(page, "Morning")).not.toBeChecked();
  await turn(page, "Morning").click();
  await expect(turn(page, "Morning")).toBeChecked();
  // The news about the first turn come meanwhile.
  await setRules(page, [LAUNDRY, { ...MORNING, enabled: false }]);
  await expect(turn(page, "Morning")).toBeChecked();
  await finishCommands(page);

  await expect(turn(page, "Morning")).toBeChecked();
  expect(await callCount(page, TURN)).toBe(2);
  expect(await lastCall(page, TURN)).toMatchObject({ enabled: true });
  await expect(section(page).getByRole("alert")).toHaveCount(0);
});

test("old news do not prove that an unanswered turn was stored", async ({
  page,
}) => {
  await openRules(page);
  await loseSecondAnswer(page, TURN);
  await turn(page, "Morning").click();
  await turn(page, "Morning").click();
  const alert = section(page).getByRole("alert");
  await expect(alert).toContainText(NO_ANSWER);
  await expect(turn(page, "Morning")).toBeChecked();
  // The page is drawn again without any news.
  await onCommand(page, DELETE, "drop");
  await expect(alert).toContainText(NO_ANSWER);

  await setRules(page, [LAUNDRY, { ...MORNING, enabled: false }]);
  await expect(turn(page, "Morning")).not.toBeChecked();
  await expect(alert).toHaveCount(0);
});

for (const isStored of [true, false]) {
  test(`no answer to a switch, and it ${isStored ? "is" : "is not"} stored`, async ({
    page,
  }) => {
    await openRules(page);
    await onCommand(page, TURN, isStored ? "lose" : "drop");
    await turn(page, "Morning").click();
    const alert = section(page).getByRole("alert");
    if (isStored) {
      await expect(turn(page, "Morning")).not.toBeChecked();
      await expect(alert).toContainText(NO_ANSWER);
      await changeDisplay(page, "hallway", {});
      await expect(alert).toHaveCount(0);
      return;
    }
    await expect(alert).toContainText(`Rule “Morning”: ${NO_ANSWER}`);
    await expect(turn(page, "Morning")).toBeChecked();
    await setRules(page, [LAUNDRY, { ...MORNING, enabled: false }]);
    await expect(turn(page, "Morning")).not.toBeChecked();
    await expect(alert).toHaveCount(0);
  });
}

test("a rule that was deleted elsewhere is refused in words", async ({
  page,
}) => {
  const text = "Rule “Morning”: This rule was already deleted.";
  await openRules(page);
  await onCommand(page, TURN, { code: "rule_unknown" });
  await turn(page, "Morning").click();
  await expect(section(page).getByRole("alert")).toHaveText(text);
  await setRules(page, [LAUNDRY]);
  await expect(rule(page, "Morning")).toHaveCount(0);

  // Now the news come first.
  await setRules(page, [LAUNDRY, MORNING]);
  await onCommand(page, DELETE, { code: "rule_unknown" });
  await onCommand(page, DELETE, "wait");
  await remove(page, "Morning").click();
  await question(page).getByRole("button", { name: "Delete rule" }).click();
  await setRules(page, []);
  await finishCommands(page);
  await expect(section(page).getByRole("alert")).toHaveText(text);
  await expect(section(page).getByRole("listitem")).toHaveCount(0);
});

test("a damaged rule can only be deleted, and others work", async ({
  page,
}) => {
  await openRules(page, [DAMAGED, MORNING]);
  const damaged = rule(page, "Unnamed rule");
  await expect(damaged).toContainText("It can only be deleted.");
  await expect(damaged.getByRole("switch")).toHaveCount(0);
  await turn(page, "Morning").click();
  await expect(turn(page, "Morning")).not.toBeChecked();

  await remove(page, "Unnamed rule").click();
  await question(page).getByRole("button", { name: "Delete rule" }).click();
  await expect(damaged).toHaveCount(0);
  expect(await lastCall(page, DELETE)).toEqual({
    type: DELETE,
    device_id: "hallway",
    rule_id: "damaged-1",
  });
});

const ruleProblems: Record<string, string[][]> = {
  "shows problems with the dashboard named by a rule": [
    [
      "no_normal_dashboard",
      "This display has no usual dashboard to go back to.",
    ],
    ["dashboard_unknown", "so this rule has no dashboard to show."],
    ["dashboard_draft", "The dashboard is a draft."],
    ["dashboard_broken", "The dashboard is broken."],
    ["display_size", "The dashboard has another size than the display."],
  ],
  "shows trigger problems, rate limits and unknown rule errors": [
    ["invalid_trigger", "Home Assistant says: “expected a time”"],
    ["trigger_missing", "is no longer in Home Assistant"],
    [
      "too_often",
      "Ignored until 18:40, because it wanted to change the display 12 times in an hour.",
    ],
    ["from_the_future", "Reload the page."],
  ],
};
for (const [description, problems] of Object.entries(ruleProblems)) {
  test(description, async ({ page }) => {
    await openDisplays(page);
    for (const [problem, text] of problems) {
      await test.step(problem, async () => {
        await setRules(
          page,
          [
            {
              ...LAUNDRY,
              problem,
              ...(problem === "invalid_trigger" && {
                problemText: "expected a time",
              }),
              ...(problem === "too_often" && {
                ignoredUntil: "2026-12-24T18:40:00+00:00",
              }),
            },
            MORNING,
          ],
          { schedule: KEPT }
        );
        await expect(title(page)).toBeVisible();

        await expect(rule(page, "Washing machine")).toContainText(text);
        await expect(rule(page, "Washing machine")).not.toContainText(problem);
        await expect(rule(page, "Morning").getByRole("alert")).toHaveCount(0);
        await expect(turn(page, "Washing machine")).toBeEnabled();
      });
    }
  });
}

test("the dashboard of a rule was deleted", async ({ page }) => {
  await openRules(page, [
    {
      ...LAUNDRY,
      show: { dashboardId: "gone-id" },
      problem: "dashboard_unknown",
    },
  ]);

  await expect(section(page)).toContainText(
    "Shows a deleted dashboard for 10 minutes"
  );
  await expect(section(page)).not.toContainText("gone-id");
});

test("a rule is deleted after a question, and the focus stays near", async ({
  page,
}) => {
  await openRules(page);
  await remove(page, "Morning").focus();
  await page.keyboard.press("Enter");
  await expect(question(page)).toContainText("“Morning”");
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(remove(page, "Morning")).toBeFocused();
  expect(await callCount(page, DELETE)).toBe(0);

  await page.keyboard.press("Enter");
  await question(page).getByRole("button", { name: "Delete rule" }).click();
  await expect(rule(page, "Morning")).toHaveCount(0);
  await expect(title(page)).toBeFocused();

  // The section stays without a rule, so its heading can have the focus.
  await remove(page, "Washing machine").click();
  await question(page).getByRole("button", { name: "Delete rule" }).click();
  await expect(title(page)).toBeFocused();
});

test("while a rule is being deleted, nothing else is done with it", async ({
  page,
}) => {
  await openRules(page);
  await onCommand(page, DELETE, "wait");
  await remove(page, "Morning").click();
  await question(page).getByRole("button", { name: "Delete rule" }).click();

  await expect(turn(page, "Morning")).toBeDisabled();
  await expect(remove(page, "Morning")).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  await remove(page, "Morning").click({ force: true });
  await expect(question(page)).toHaveCount(0);
  await expect(turn(page, "Washing machine")).toBeEnabled();
  await finishCommands(page);
  await expect(rule(page, "Morning")).toHaveCount(0);
  expect(await callCount(page, DELETE)).toBe(1);
});

test("the question closes when its rule or its display goes away", async ({
  page,
}) => {
  await openRules(page);
  await remove(page, "Morning").click();
  await expect(question(page)).toBeVisible();
  await setRules(page, [LAUNDRY]);
  await expect(question(page)).toHaveCount(0);
  await expect(title(page)).toBeFocused();

  await openDisplaysAgain(page);
  await remove(page, "Washing machine").click();
  await expect(question(page)).toBeVisible();
  await page.evaluate(() => window.__ODS_E2E__.setDevices(["kitchen"], []));
  await changeDisplay(page, "kitchen", {});
  await expect(question(page)).toHaveCount(0);
  await expect(page.locator("ods-settings-displays .notice")).toHaveText(
    "Hallway display is no longer in Home Assistant."
  );
});

const openDisplaysAgain = async (page: Page) => {
  await openDisplays(page, { devices: ["hallway", "kitchen"] });
  await setRules(page, [LAUNDRY], { schedule: KEPT });
  await row(page, "Hallway display").click();
  await expect(back(page)).toBeVisible();
};

test("the rule that runs is named, and can be ended", async ({ page }) => {
  await openRules(page, [LAUNDRY, MORNING], { running: RUNNING });
  await expect(state(page)).toHaveText("Weather until 18:30");
  await expect(rule(page, "Washing machine")).toContainText("Runs now");
  await expect(rule(page, "Morning")).not.toContainText("Runs now");
  await end(page).focus();
  await page.keyboard.press("Enter");

  await expect(end(page)).toHaveCount(0);
  await expect(state(page)).toBeEmpty();
  await expect(title(page)).toBeFocused();
  await expect(section(page)).not.toContainText("Runs now");
  expect(await lastCall(page, END)).toEqual({
    type: END,
    device_id: "hallway",
  });
});

test("a message is named on a phone in German, and the keyboard ends it", async ({
  page,
}) => {
  const name = "Hallway display";
  const pause = { until: "2026-12-24T19:20:00+00:00" };
  const message = {
    dashboardId: "message-0f3a",
    dashboardName: "",
    at: "2026-12-24T18:20:00Z",
  };
  await page.setViewportSize({ width: 360, height: 740 });
  await openDisplays(page, {
    devices: ["hallway", "kitchen"],
    language: "de",
    settings: "Einstellungen öffnen",
  });
  await changeDisplay(page, "hallway", {
    schedule: KEPT,
    running: { kind: "message", endsAt: "2026-12-24T18:30:00+00:00" },
    lastDashboardId: message.dashboardId,
  });
  await changeHealth(page, "hallway", {
    lastConfirmed: { ...message, sendId: "a", picture: null },
  });
  await setLastSends(page, "hallway", [
    { ...message, id: "a", cause: "message", detail: null },
  ]);
  await expect(row(page, name)).toContainText("Eine Nachricht bis 18:30");
  await row(page, name).click();

  await expect(state(page)).toHaveText("Eine Nachricht bis 18:30");
  await expect(details(page)).toContainText(
    "Eine Nachricht wird bis 18:30 gezeigt."
  );
  for (const part of ["ods-display-condition", "ods-last-sends"]) {
    await expect(page.locator(part)).toContainText("Eine Nachricht");
  }
  await expect(details(page)).not.toContainText("Regel läuft");
  await expect(details(page)).not.toContainText("gelöscht");
  await changeDisplay(page, "hallway", { pause });
  await expect(section(page)).toContainText(
    "Deshalb ändert sich erst nach der Pause, was es zeigt."
  );
  await changeDisplay(page, "hallway", { pause: null });
  const body = page.locator("ods-settings .settings");
  expect(
    await body.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);

  await section(page)
    .getByRole("button", { name: "Übliches Dashboard zeigen" })
    .focus();
  await page.keyboard.press("Enter");
  await expect(state(page)).toBeEmpty();
  await expect(
    section(page).getByRole("heading", { name: "Regeln" })
  ).toBeFocused();
  expect(await lastCall(page, END)).toEqual({
    type: END,
    device_id: "hallway",
  });
});

test("a rule without an end shows no time", async ({ page }) => {
  await openRules(page, [{ ...LAUNDRY, forMinutes: null }], {
    running: { ...RUNNING, endsAt: undefined },
  });
  await expect(state(page)).toHaveText("Weather");
  await expect(end(page)).toBeVisible();
});

test("a rule that shows the usual dashboard needs no way back", async ({
  page,
}) => {
  const usual = { ...LAUNDRY, show: { dashboardId: null } };
  await openRules(page, [usual], {
    running: { ...RUNNING, dashboardId: "day" },
  });
  await expect(state(page)).toHaveText("My day until 18:30");
  await expect(end(page)).toHaveCount(0);
});

test("explains when the usual dashboard is unavailable and offers a way back once restored", async ({
  page,
}) => {
  await openDisplays(page);
  for (const [usual, dashboard, text] of [
    ["none", null, "Choose a usual dashboard to end this rule."],
    [
      "a draft",
      "draft",
      "The usual dashboard cannot be shown now. Choose another one above to end this rule.",
    ],
    [
      "a deleted one",
      "gone",
      "The usual dashboard cannot be shown now. Choose another one above to end this rule.",
    ],
  ] as const) {
    await test.step(usual, async () => {
      await setRules(page, [LAUNDRY], {
        running: RUNNING,
        schedule: dashboard && { ...KEPT, dashboardId: dashboard },
      });
      await expect(title(page)).toBeVisible();
      await expect(state(page)).toHaveText("Weather until 18:30");
      await expect(section(page)).toContainText(text);
      await expect(end(page)).toHaveCount(0);

      await changeDisplay(page, "hallway", { schedule: KEPT });
      await expect(end(page)).toBeVisible();
      await expect(section(page)).not.toContainText(text);
    });
  }
});

test("all times are those of Home Assistant", async ({ page }) => {
  const hint = "These times are those of Home Assistant.";
  await openRules(
    page,
    [
      MORNING,
      {
        ...LAUNDRY,
        problem: "too_often",
        ignoredUntil: "2026-12-24T18:40:00+00:00",
      },
    ],
    { running: RUNNING }
  );
  await expect(section(page)).not.toContainText(hint);
  await page.evaluate(() => {
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: object;
    };
    panel.hass = { ...panel.hass, config: { time_zone: "Asia/Tokyo" } };
  });

  await expect(state(page)).toHaveText("Weather until 03:30");
  await expect(rule(page, "Washing machine")).toContainText(
    "Ignored until 03:40"
  );
  await expect(rule(page, "Morning")).toContainText("until 09:00");
  await expect(section(page)).toContainText(hint);
  await edit(page, "Morning").click();
  await expect(editor(page)).toContainText("until 09:00");
  await expect(editor(page)).toContainText(hint);
});

test("a time that is over goes away without any news", async ({ page }) => {
  await openRules(page, [LAUNDRY], {
    running: { ...RUNNING, endsAt: "2026-12-24T18:20:01+00:00" },
  });
  await expect(state(page)).toHaveText("Weather until 18:20");
  await page.clock.setFixedTime(new Date(NOW.getTime() + 1500));

  // An earlier rule may run now.
  await expect(state(page)).toHaveText("");
  await expect(end(page)).toBeVisible();
  await expect(section(page)).not.toContainText("Runs now");

  // The help about a message goes with it, also in a pause.
  const message = { kind: "message", endsAt: RUNNING.endsAt };
  const help = "so what it shows changes only after the pause";
  const pause = { until: null };
  await changeDisplay(page, "hallway", { running: message, pause });
  await expect(section(page)).toContainText(help);
  const isOver = { ...message, endsAt: "2026-12-24T18:20:01+00:00" };
  await changeDisplay(page, "hallway", { running: isOver });
  await expect(section(page)).not.toContainText(help);
});

test("a rule that ends just before the button is pressed", async ({ page }) => {
  await openRules(page, [LAUNDRY], { running: RUNNING });
  await onCommand(page, END, "wait");
  await end(page).click();
  await expect(end(page)).toHaveAttribute("aria-disabled", "true");
  await end(page).click({ force: true });
  await changeDisplay(page, "hallway", { running: null });
  await expect(end(page)).toHaveCount(0);
  await finishCommands(page);

  await expect(section(page).getByRole("alert")).toHaveCount(0);
  expect(await callCount(page, END)).toBe(1);
});

test("in a pause the picture stays after a rule was ended", async ({
  page,
}) => {
  await openRules(page, [LAUNDRY], {
    running: RUNNING,
    pause: { until: "2026-12-24T19:20:00+00:00" },
  });
  const stays =
    "The display is paused, so a rule changes what it shows only after the pause.";
  await expect(section(page)).toContainText(stays);
  await end(page).click();

  await expect(end(page)).toHaveCount(0);
  await expect(details(page)).toContainText("The display keeps what it shows.");
  await expect(details(page)).toContainText("Paused until 19:20");
});

test("Home Assistant restarts while the page is open", async ({ page }) => {
  await openRules(page, [LAUNDRY, MORNING], { running: RUNNING });
  await page.evaluate(() => window.__ODS_E2E__.connection.lose());
  await onCommand(page, END, "drop");
  await end(page).click();
  await expect(section(page).getByRole("alert")).toContainText(NO_ANSWER);
  await expect(rule(page, "Morning")).toBeVisible();
  await changeDisplay(page, "hallway", { rules: [MORNING], running: null });
  await page.evaluate(() => window.__ODS_E2E__.connection.restore());

  await expect(rule(page, "Washing machine")).toHaveCount(0);
  await expect(rule(page, "Morning")).toBeVisible();
  await expect(section(page).getByRole("alert")).toHaveCount(0);
});

test("the question closes when the schedules cannot be read", async ({
  page,
}) => {
  await openRules(page);
  await remove(page, "Morning").click();
  await page.evaluate(() => window.__ODS_E2E__.displays.loseSchedules());
  await expect(question(page)).toHaveCount(0);
  await expect(
    page.locator("ods-settings-displays").getByRole("alert")
  ).toContainText("Studio cannot read its file");
});

test("a failure after the tab was left is told in the page", async ({
  page,
}) => {
  await openRules(page);
  await onCommand(page, TURN, { code: "save_unconfirmed" });
  await onCommand(page, TURN, "wait");
  await turn(page, "Morning").click();
  await page.getByRole("tab", { name: "Fonts" }).click();
  await finishCommands(page);

  await expect(page.locator("ods-app .guide-news")).toContainText(
    "Settings of Hallway display: Rule “Morning”: Studio could not check that this was saved."
  );
  expect(await page.evaluate(() => window.__ODS_E2E__.displays.listening)).toBe(
    0
  );
});

test("a rule is edited on a page of its own, also with the keyboard", async ({
  page,
}) => {
  await openDisplaysAgain(page);
  await setRules(page, [LAUNDRY, MORNING]);
  await edit(page, "Morning").focus();
  await page.keyboard.press("Enter");
  await expect(pageTitle(page)).toBeFocused();
  await expect(details(page)).toBeHidden();
  await expect(save(page)).toHaveAttribute("disabled");
  await expect(editor(page)).toContainText("Shows Weather until 09:00");

  // Without a change nothing is asked. Each Escape goes up one level.
  await page.keyboard.press("Escape");
  await expect(edit(page, "Morning")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pageTitle(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(atTime(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(starts(page).getByLabel("Entity")).toBeFocused();
  await starts(page).getByRole("button").last().focus();
  await page.keyboard.press("Tab");
  await expect(shown(page)).toBeFocused();
  await shown(page).selectOption({ label: "The usual dashboard" });
  await expect(editor(page)).toContainText(
    "Goes back to the usual dashboard until 09:00"
  );
  await page.keyboard.press("Tab");
  await expect(howLong(page)).toBeFocused();
  await nameField(page).fill(" ");
  await expect(editor(page)).toContainText("Enter a name for the rule.");
  await page.keyboard.press("Enter");
  expect(await callCount(page, SET)).toBe(0);
  await nameField(page).fill("Good morning");

  await onCommand(page, SET, "wait");
  await save(page).click();
  await expect(save(page)).toHaveText("Saving…");
  await expect(nameField(page)).toHaveAttribute("readonly");
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    return dialog.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect(save(page)).toBeFocused();
  expect(question).toBe("The change is still being saved. Leave anyway?");
  await save(page).click();
  await finishCommands(page);
  await expect(editor(page)).toHaveCount(0);
  await expect(edit(page, "Good morning")).toBeFocused();
  expect(await callCount(page, SET)).toBe(1);
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    rule: { ...MORNING, name: "Good morning", show: { dashboardId: null } },
    based_on: MORNING,
  });
  await page.keyboard.press("Escape");
  await expect(row(page, "Hallway display")).toBeFocused();
});

/** Every save from now on, also one that never reaches the backend. */
const recordSaves = async (page: Page) => {
  const saves: unknown[] = [];
  await page.exposeFunction("noteSave", (save: unknown) => saves.push(save));
  await page.evaluate((type) => {
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: { callWS: (message: { type: string }) => Promise<unknown> };
    };
    const { hass } = panel;
    const { noteSave } = window as unknown as {
      noteSave: (save: unknown) => Promise<void>;
    };
    const callWS = async (message: { type: string }): Promise<unknown> => {
      if (message.type === type) await noteSave(message);
      return hass.callWS(message);
    };
    panel.hass = { ...hass, callWS };
  }, SET);
  return () => saves;
};

test("a new rule without an answer is saved again, and is only one", async ({
  page,
}) => {
  await openRules(page, []);
  await add(page).focus();
  await page.keyboard.press("Enter");
  await expect(
    editor(page).getByRole("heading", { name: "New rule" })
  ).toBeFocused();
  // Nothing was typed yet, so nothing is asked.
  await page.keyboard.press("Escape");
  await expect(add(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(starts(page)).toContainText("Choose at least one thing");
  await expect(save(page)).toHaveAttribute("disabled");
  await press(page, "Add time");
  await startTime(page).fill("18:00");
  // The usual dashboard is not offered first, and the name is that of what is shown.
  await expect(nameField(page)).toHaveValue("Weather");
  await shown(page).selectOption({ label: "The usual dashboard" });
  await expect(nameField(page)).toHaveValue("The usual dashboard");
  // A name that is empty was emptied by the user.
  await nameField(page).fill("");
  await shown(page).selectOption({ label: "Weather" });
  await expect(nameField(page)).toHaveValue("");
  await nameField(page).fill("Weather");
  await howLong(page).selectOption({ label: "For some minutes" });
  await minutes(page).fill("120");
  await expect(editor(page)).toContainText("Shows Weather for 2 hours");
  await expect(editor(page)).toContainText("starts as soon as you save");

  await onCommand(page, SET, "drop");
  const sent = await recordSaves(page);
  await save(page).click();
  await expect(editor(page)).toContainText(NO_ANSWER);
  await save(page).click();
  await expect(edit(page, "Weather")).toBeFocused();
  await expect(section(page).getByRole("listitem")).toHaveCount(1);
  const [first, second, ...others] = sent();
  expect(second).toEqual(first);
  expect(others).toEqual([]);
  expect(first).toMatchObject({
    based_on: null,
    rule: {
      name: "Weather",
      enabled: true,
      triggers: [{ trigger: "time", at: "18:00" }],
      show: { dashboardId: "weather" },
      forMinutes: 120,
    },
  });

  // It was stored after all, although no answer says so.
  await add(page).click();
  await press(page, "Add time");
  await startTime(page).fill("20:00");
  await nameField(page).fill("Evening");
  await onCommand(page, SET, "lose");
  await save(page).click();
  await expect(edit(page, "Evening")).toBeFocused();
  await expect(section(page).getByRole("listitem")).toHaveCount(2);
});

test("what starts a rule is changed, and refused beside the picker", async ({
  page,
}) => {
  const timed = { ...MORNING, triggers: [{ trigger: "time", at: "07:00" }] };
  await openRules(page, [LAUNDRY, timed]);
  await edit(page, "Morning").click();
  await startTime(page).focus();
  // The news come often. They must not close what is open in the picker.
  await setRules(page, [timed]);
  await expect(startTime(page)).toBeFocused();
  await startTime(page).fill("");
  await expect(save(page)).not.toHaveAttribute("disabled");
  await save(page).click();
  const refused = starts(page).getByRole("alert");
  await expect(refused).toContainText(
    "The message is: “expected HH:MM or HH:MM:SS”"
  );
  await expect(editor(page).getByRole("alert")).toHaveCount(1);
  // A change elsewhere of something else does not make the time right.
  await setRules(page, [{ ...timed, enabled: false }]);
  await expect(refused).toContainText("expected HH:MM");
  await setRules(page, [timed]);
  await startTime(page).fill("08:00");
  await expect(refused).toHaveCount(0);

  await setRules(page, [
    { ...timed, triggers: [{ trigger: "time", at: "06:00" }] },
  ]);
  await expect(startTime(page)).toHaveValue("08:00");
  await expect(starts(page)).toContainText("was changed elsewhere");
  await press(page, "Remove");
  await expect(refused).toContainText("Choose at least one thing");
  await expect(save(page)).toHaveAttribute("disabled");
  await press(page, "Add time");
  await startTime(page).fill("09:30");
  await save(page).click();
  await expect(edit(page, "Morning")).toBeFocused();
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...timed, triggers: [{ trigger: "time", at: "09:30" }] },
  });
});

test("a time and a button of the display are added with a short way", async ({
  page,
}) => {
  const added = (name: string) =>
    `“${name}” starts this rule. You can change it below.`;
  await openRules(page, [MORNING]);
  await edit(page, "Morning").click();
  await expect(atTime(page)).toBeVisible();
  await expect(onButton(page)).toHaveCount(0);

  // The display wakes up, and somebody turns on the entity of a button.
  await setRules(page, [MORNING], { buttons: [UP] });
  await starts(page).getByRole("button", { name: "Edit in YAML" }).click();
  await onButton(page).click();
  await expect(starts(page).getByRole("status")).toHaveText(added("Up"));
  await setRules(page, [MORNING], { buttons: [UP, DOWN] });
  await onButton(page).focus();
  await page.keyboard.press("Enter");
  const question = page.getByRole("dialog", { name: "Which button?" });
  await expect(choice(page, "Up")).toBeFocused();
  // Escape closes the question and not the page.
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(onButton(page)).toBeFocused();
  // Right after that, a click would not open it again.
  await page.clock.setFixedTime(new Date(NOW.getTime() + 1000));
  await page.keyboard.press("Enter");
  await choice(page, "Down").click();
  await expect(question).toHaveCount(0);
  await expect(starts(page).getByRole("status")).toHaveText(added("Down"));
  // The same one again is no other start.
  await onButton(page).click();
  await choice(page, "Up").click();
  await expect(starts(page).getByRole("status")).toHaveText(added("Up"));
  await expect(starts(page).getByLabel("Target")).toHaveCount(2);
  await atTime(page).click();
  await expect(startTime(page)).toHaveValue("07:00:00");
  // What is open in the picker did not close.
  await expect(starts(page).getByLabel("YAML")).toHaveCount(1);
  await startTime(page).fill("06:30");
  await expect(starts(page).getByRole("status")).toHaveText("");
  await atTime(page).click();
  await expect(startTime(page)).toHaveCount(2);

  await save(page).click();
  await expect(edit(page, "Morning")).toBeFocused();
  const received = (entity: string, press: string) => ({
    trigger: "event.received",
    target: { entity_id: [entity] },
    options: { event_type: [press] },
  });
  expect(await lastCall(page, SET)).toMatchObject({
    rule: {
      ...MORNING,
      triggers: [
        ...MORNING.triggers,
        received("event.hallway_up", "press_start"),
        received("event.hallway_down", "button_up"),
        { trigger: "time", at: "06:30" },
        { trigger: "time", at: "07:00:00" },
      ],
    },
  });
  await expect(rule(page, "Morning")).toContainText(
    "Started by: something in Home Assistant, Up, Down, 06:30, 07:00"
  );
});

test("a swipe and a touch area start a rule, and one that is gone is named", async ({
  page,
}) => {
  const list = [
    { id: "a", dashboardId: "day", minutes: 30 },
    { id: "b", dashboardId: "weather", minutes: null },
  ];
  const touch = {
    schedule: { ...KEPT, dashboardId: null, list },
    touchEntityId: "event.hallway_touch",
  };
  await openDisplays(page, { dashboards: [DAY, TOUCHED] });
  await setRules(page, [], touch);
  await add(page).click();
  await bySwipe(page).click();
  await choice(page, "Swipe right").click();
  await expect(starts(page).getByRole("status")).toContainText("“Swipe right”");
  await expect(shown(page)).toHaveValue("previous");
  await bySwipe(page).click();
  await choice(page, "Swipe left").click();
  await expect(shown(page)).toHaveValue("next");
  await press(page, "Remove");
  await expect(shown(page)).toHaveValue("previous");
  await press(page, "Remove");
  await expect(shown(page)).toHaveValue("weather");
  await shown(page).selectOption("previous");
  await bySwipe(page).click();
  await choice(page, "Swipe left").click();
  await onArea(page).click();
  await expect(shown(page)).toHaveValue("previous");
  await save(page).click();

  const received = (name: string) => ({
    trigger: "event.received",
    target: { entity_id: [touch.touchEntityId] },
    options: { event_type: [name] },
  });
  expect(await lastCall(page, SET)).toMatchObject({
    rule: {
      triggers: [received("swipe_left"), received("Lamp")],
      show: { move: "previous" },
    },
  });
  await expect(section(page)).toContainText(
    "Started by: Swipe left, Touch area Lamp"
  );
  await expect(section(page).getByRole("alert")).toHaveCount(0);

  const missing = "No dashboard for this display has a touch area “Door”.";
  await setRules(page, [{ ...MORNING, triggers: [received("Door")] }]);
  await expect(rule(page, "Morning").getByRole("alert")).toHaveText(missing);
  await edit(page, "Morning").click();
  await expect(starts(page).getByRole("alert")).toHaveText(missing);
});

test("no more is added than a rule can have", async ({ page }) => {
  const triggers = Array.from({ length: 9 }, () => MORNING.triggers[0]);
  await openRules(page, [{ ...MORNING, triggers }], { buttons: [UP] });
  await edit(page, "Morning").click();
  await onButton(page).click();

  await expect(starts(page).getByRole("status")).toContainText("at most 10");
  await expect(atTime(page)).toHaveAttribute("aria-disabled", "true");
  await atTime(page).click({ force: true });
  await expect(startTime(page)).toHaveCount(0);
  await expect(onButton(page)).toHaveAttribute("aria-disabled", "true");
});

test("a rule can be edited while the picker of Home Assistant does not come", async ({
  page,
}) => {
  await openDisplays(page, { address: "&hold-picker" });
  await setRules(page, [MORNING], { schedule: KEPT });
  await page.clock.install({ time: NOW });
  await edit(page, "Morning").click();
  await expect(starts(page).getByRole("status")).toContainText("Loading");
  await page.clock.runFor(10_100);
  await expect(starts(page).getByRole("alert")).toContainText("did not load");
  // Nobody could see or change what it adds.
  await expect(atTime(page)).toHaveCount(0);
  await nameField(page).fill("Good morning");
  await save(page).click();
  await expect(edit(page, "Good morning")).toBeFocused();
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...MORNING, name: "Good morning" },
  });
  await edit(page, "Good morning").click();
  await nameField(page).fill("Early");
  // It works as soon as it comes, and nothing that was typed is lost.
  await page.evaluate(() => window.dispatchEvent(new Event("load-picker")));
  await expect(starts(page).getByLabel("Entity")).toHaveValue("sensor.washer");
  await expect(starts(page).getByRole("alert")).toHaveCount(0);
  await expect(nameField(page)).toHaveValue("Early");
});

test("an old trigger stays as it is until it is changed", async ({ page }) => {
  const old = {
    ...MORNING,
    triggers: [
      { trigger: "time", at: "07:00" },
      { platform: "time", at: "07:00" },
      { platform: "event", event_type: "ring", context: { user_id: "one" } },
    ],
  };
  await openRules(page, [old]);
  await edit(page, "Morning").click();
  await expect(startTime(page).first()).toHaveValue("07:00");
  await nameField(page).fill("Early");
  await save(page).click();
  await expect(edit(page, "Early")).toBeFocused();
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...old, name: "Early" },
    based_on: old,
  });
  await edit(page, "Early").click();
  await starts(page).getByLabel("User").fill("two");
  await press(page, "Add webhook");
  await save(page).click();
  await expect(edit(page, "Early")).toBeFocused();
  const triggers = [
    ...old.triggers.slice(0, 2),
    { trigger: "event", event_type: "ring", context: { user_id: "two" } },
    // The picker makes up its ID only after it told of the new trigger.
    { trigger: "webhook", webhook_id: "made-up" },
  ];
  expect(await lastCall(page, SET)).toMatchObject({ rule: { triggers } });
});

test("YAML that Home Assistant cannot read is not lost silently", async ({
  page,
}) => {
  const timed = { ...MORNING, triggers: [{ trigger: "time", at: "07:00" }] };
  await openRules(page, [timed]);
  await edit(page, "Morning").click();
  await press(page, "Edit in YAML");
  const yaml = starts(page).getByLabel("YAML");
  const wrong = '{"trigger": "time", "at": ';
  await yaml.fill(wrong);
  const unread = starts(page).getByRole("alert");
  await expect(unread).toContainText("cannot read the YAML");
  await atTime(page).click({ force: true });
  await expect(atTime(page)).toHaveAttribute("aria-disabled", "true");
  await expect(yaml).toHaveValue(wrong);
  await nameField(page).fill("Early");
  await expect(save(page)).toHaveAttribute("disabled");
  await nameField(page).fill("Morning");
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    return dialog.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeVisible();
  expect(question).toContain("is not saved. Leave without it?");
  // What somebody else stores does not take its place.
  await setRules(page, [
    { ...timed, triggers: [{ trigger: "time", at: "05:00" }] },
  ]);
  await expect(starts(page)).toContainText("was changed elsewhere");
  await expect(yaml).toHaveValue(wrong);

  await yaml.fill(`${wrong}"0`);
  await yaml.fill(`${wrong}"06:00"}`);
  await expect(unread).toHaveCount(0);
  await expect(yaml).toBeFocused();
  // It is right as YAML, but no trigger, so the picker fails and tells nothing.
  await yaml.fill('["word"]');
  await expect(unread).toContainText("cannot read the YAML");
  // The stand-in draws itself anew when it comes back, so what was typed is gone.
  await page.locator("ods-trigger-picker").evaluate((picker) => {
    const { parentNode, nextSibling } = picker;
    picker.remove();
    parentNode!.insertBefore(picker, nextSibling);
  });
  await expect(unread).toHaveCount(0);
  await press(page, "Remove");
  await expect(unread).toContainText("Choose at least one thing");
  await press(page, "Add time");
  await startTime(page).fill("09:30");
  await save(page).click();
  await expect(edit(page, "Morning")).toBeFocused();
});

test("how long a rule lasts is checked at its field, and changed", async ({
  page,
}) => {
  await openRules(page, [LAUNDRY], { running: RUNNING });
  await edit(page, "Washing machine").click();
  await expect(minutes(page)).toHaveValue("10");
  await expect(atOnce(page)).toHaveCount(0);
  await expect(editor(page)).toContainText("This rule runs now.");
  await minutes(page).fill("");
  const wrong = "Enter whole minutes, from 1 to 10080 (7 days).";
  await expect(minutes(page)).toHaveAccessibleDescription(wrong);
  await expect(editor(page)).not.toContainText("for 10 minutes");
  await minutes(page).press("Enter");
  await expect(save(page)).toHaveAttribute("disabled");
  await minutes(page).fill("1.5");
  await expect(editor(page).getByRole("alert")).toHaveText(wrong);
  await howLong(page).selectOption({ label: "Until a time" });
  const time = editor(page).getByLabel("Time", { exact: true });
  await time.fill("");
  await expect(time).toHaveAccessibleDescription("Enter a time.");
  await expect(save(page)).toHaveAttribute("disabled");
  await time.fill("21:15");
  await expect(editor(page)).toContainText("Shows Weather until 21:15");
  expect(await callCount(page, SET)).toBe(0);
  await time.press("Enter");
  await expect(rule(page, "Washing machine")).toContainText("until 21:15");
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...LAUNDRY, forMinutes: null, until: "21:15" },
  });

  // Without an end it can wait for the shortest interval, or not.
  await edit(page, "Washing machine").click();
  await howLong(page).selectOption({
    label: "Until something else changes it",
  });
  await atOnce(page).click();
  await expect(editor(page)).toContainText("empties the battery sooner");
  await save(page).click();
  await expect(editor(page)).toHaveCount(0);
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...LAUNDRY, forMinutes: null, until: null, urgent: true },
  });
  await changeDisplay(page, "hallway", { power: "external" });
  await edit(page, "Washing machine").click();
  await expect(atOnce(page)).toBeChecked();
  await expect(editor(page)).not.toContainText("battery");
});

test("a refused dashboard is told at its field, and the input stays", async ({
  page,
}) => {
  await openRules(page);
  await edit(page, "Morning").click();
  await nameField(page).fill("Good morning");
  await shown(page).selectOption({ label: "My day" });
  await onCommand(page, SET, { code: "dashboard_draft" });
  await save(page).click();
  const refused = "This dashboard is a draft. Set it to Ready first.";
  await expect(shown(page)).toHaveAccessibleDescription(refused);
  await expect(editor(page).getByRole("alert")).toHaveCount(1);
  await expect(nameField(page)).toHaveValue("Good morning");
  await expect(shown(page)).toHaveValue("day");
  // It is about that dashboard only.
  await shown(page).selectOption({ label: "Weather" });
  await expect(editor(page).getByRole("alert")).toHaveCount(0);

  await onCommand(page, SET, { code: "save_unconfirmed" });
  await save(page).click();
  await expect(editor(page).getByRole("alert")).toHaveText(
    "Studio could not check that this was saved. Reload the page to see what is stored."
  );
});

test("leaving a rule asks only with changes, and hides no other failure", async ({
  page,
}) => {
  await openRules(page);
  await onCommand(page, TURN, { code: "save_unconfirmed" });
  await onCommand(page, TURN, "wait");
  await turn(page, "Washing machine").click();
  await edit(page, "Morning").click();
  await finishCommands(page);
  await page.keyboard.press("Escape");
  await expect(edit(page, "Morning")).toBeFocused();
  await expect(section(page).getByRole("alert")).toContainText(
    "Rule “Washing machine”: Studio could not check"
  );
  const before = await callCount(page, SET);
  await edit(page, "Morning").click();
  await nameField(page).fill("Good morning");
  const questions: string[] = [];
  let isAgreed = false;
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    return isAgreed ? dialog.accept() : dialog.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect(nameField(page)).toBeFocused();
  await page.getByRole("tab", { name: "Fonts" }).click();
  await expect(nameField(page)).toHaveValue("Good morning");

  isAgreed = true;
  await editor(page)
    .getByRole("button", { name: "Back to Hallway display" })
    .click();
  await expect(edit(page, "Morning")).toBeFocused();
  expect(questions).toEqual(
    Array(3).fill(
      "Something that you changed for Hallway display is not saved. Leave without it?"
    )
  );
  // Nothing of it is left.
  await page.getByRole("tab", { name: "Fonts" }).click();
  await expect(section(page)).toHaveCount(0);
  expect(questions).toHaveLength(3);
  expect(await callCount(page, SET)).toBe(before);
});

test("a rule without an answer stays open until it is known to be stored", async ({
  page,
}) => {
  await openRules(page);
  await edit(page, "Morning").click();
  await nameField(page).fill("Good morning");
  await onCommand(page, SET, "drop");
  await nameField(page).press("Enter");
  await expect(editor(page).getByRole("alert")).toContainText(NO_ANSWER);
  await expect(nameField(page)).toHaveValue("Good morning");
  await expect(save(page)).not.toHaveAttribute("disabled");

  // It was stored after all, but the user wants something else by now.
  await nameField(page).fill("Sunrise");
  await setRules(page, [LAUNDRY, { ...MORNING, name: "Good morning" }]);
  await expect(editor(page).getByRole("alert")).toHaveCount(0);
  await expect(nameField(page)).toHaveValue("Sunrise");
  await onCommand(page, SET, "drop");
  await save(page).click();
  await expect(editor(page).getByRole("alert")).toContainText(NO_ANSWER);

  await setRules(page, [LAUNDRY, { ...MORNING, name: "Sunrise" }]);
  await expect(editor(page)).toHaveCount(0);
  await expect(edit(page, "Sunrise")).toBeFocused();
  await expect(section(page).getByRole("alert")).toHaveCount(0);
});

test("what happens to a rule elsewhere loses no input", async ({ page }) => {
  await openRules(page);
  await edit(page, "Morning").click();
  await nameField(page).fill("Good morning");
  // An input method that is still composing keeps its text and its Escape.
  await nameField(page).press("End");
  const keyboard = await page.context().newCDPSession(page);
  await keyboard.send("Input.imeSetComposition", {
    text: "ni",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await expect(nameField(page)).toHaveValue("Good morningni");
  await setRules(page, [LAUNDRY, { ...MORNING, until: "11:00" }]);
  await expect(editor(page)).toContainText("Shows Weather until 11:00");
  await expect(nameField(page)).toHaveValue("Good morningni");
  await nameField(page).evaluate((field) =>
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        isComposing: true,
        bubbles: true,
        composed: true,
      })
    )
  );
  await expect(nameField(page)).toBeFocused();
  await keyboard.send("Input.insertText", { text: "你" });
  await expect(nameField(page)).toHaveValue("Good morning你");
  await nameField(page).fill("Good morning");

  const others = { until: "10:00", enabled: false };
  await setRules(page, [LAUNDRY, { ...MORNING, ...others }]);
  await expect(editor(page)).toContainText("Shows Weather until 10:00");
  await expect(editor(page).getByRole("alert")).toHaveCount(0);
  await setRules(page, [LAUNDRY, { ...MORNING, ...others, name: "Dawn" }]);
  await expect(editor(page).getByRole("alert")).toContainText(
    "This rule was changed meanwhile."
  );
  await expect(nameField(page)).toHaveValue("Good morning");
  // What comes while a save gets no answer is in the next one.
  await onCommand(page, SET, "drop");
  await onCommand(page, SET, "wait");
  await save(page).click();
  await expect(save(page)).toHaveText("Saving…");
  const later = { until: "12:00", enabled: true };
  await setRules(page, [LAUNDRY, { ...MORNING, ...later, name: "Dawn" }]);
  await finishCommands(page);
  await expect(editor(page)).toContainText(NO_ANSWER);
  await save(page).click();
  await finishCommands(page);
  await expect(editor(page)).toHaveCount(0);
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...MORNING, ...later, name: "Good morning" },
  });

  await edit(page, "Good morning").click();
  await nameField(page).fill("Early");
  await setRules(page, [LAUNDRY]);
  await expect(editor(page).getByRole("alert")).toContainText(
    "This rule was deleted meanwhile"
  );
  await expect(nameField(page)).toHaveValue("Early");
  page.on("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Escape");
  await expect(
    details(page).getByRole("heading", { name: "Hallway display" })
  ).toBeFocused();
});

test("a save never takes back what somebody else stored at the same moment", async ({
  page,
}) => {
  await openRules(page);
  await edit(page, "Washing machine").click();
  await minutes(page).fill("20");
  await onCommand(page, SET, "wait");
  await save(page).click();
  const changed = { ...LAUNDRY, forMinutes: 30 };
  await setRules(page, [changed, MORNING]);
  await finishCommands(page);
  await expect(editor(page).getByRole("alert")).toHaveCount(1);
  await expect(editor(page)).toContainText("so nothing was saved yet");
  await expect(minutes(page)).toHaveValue("20");
  await expect(editor(page)).toContainText(
    "Stored now: Shows Weather for 30 minutes"
  );

  await save(page).click();
  await finishCommands(page);
  await expect(rule(page, "Washing machine")).toContainText("for 20 minutes");
  expect(await lastCall(page, SET)).toMatchObject({ based_on: changed });

  // A choice that no longer counts is still there, until the user takes it back.
  const stays = { ...LAUNDRY, forMinutes: null };
  await setRules(page, [stays]);
  await edit(page, "Washing machine").click();
  await atOnce(page).click();
  await setRules(page, [LAUNDRY]);
  await expect(editor(page)).toContainText("has an end now");
  await expect(atOnce(page)).toBeChecked();
  await atOnce(page).click();
  await expect(atOnce(page)).toHaveCount(0);
  await expect(save(page)).toHaveAttribute("disabled");
  await minutes(page).fill("20");
  await setRules(page, [{ ...stays, show: { move: "next" } }]);
  await expect(editor(page).getByRole("alert").first()).toContainText(
    "it cannot have an end"
  );
  await expect(save(page)).toHaveAttribute("disabled");
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    return dialog.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeVisible();
  expect(question).not.toBe("");
});

test("a rule that was deleted elsewhere is saved as a new one, only once", async ({
  page,
}) => {
  await openRules(page);
  await edit(page, "Morning").click();
  await nameField(page).fill("Early");
  await onCommand(page, SET, "wait");
  await save(page).click();
  await setRules(page, [LAUNDRY]);
  await finishCommands(page);
  await expect(editor(page).getByRole("alert")).toHaveText(
    "This rule was deleted meanwhile. What you chose here is still there, and you can save it as a new rule."
  );
  await expect(nameField(page)).toHaveValue("Early");
  const saveAsNew = editor(page).locator("ha-button", {
    hasText: "Save as a new rule",
  });
  await onCommand(page, SET, "drop");
  await saveAsNew.click();
  await expect(editor(page)).toContainText(NO_ANSWER);
  await saveAsNew.click();
  await finishCommands(page);

  await expect(edit(page, "Early")).toBeFocused();
  await expect(section(page).getByRole("listitem")).toHaveCount(2);
  // With the ID that it had, so that the backend knows it when it comes again.
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    rule: { ...MORNING, name: "Early" },
    based_on: null,
  });
});

test("the page of a rule goes away with its display, and says what is lost", async ({
  page,
}) => {
  await openDisplaysAgain(page);
  await edit(page, "Washing machine").click();
  await nameField(page).fill("Laundry");
  await page.evaluate(() => window.__ODS_E2E__.setDevices(["kitchen"], []));
  await changeDisplay(page, "kitchen", {});
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator("ods-settings-displays .notice")).toHaveText(
    "Hallway display is no longer in Home Assistant. What you had not saved for it is lost."
  );
});

test("a rule that moves a list keeps that when it is edited", async ({
  page,
}) => {
  const next = { ...LAUNDRY, show: { move: "next" }, forMinutes: null };
  await openRules(page, [next]);
  await details(page).getByText("More", { exact: true }).click();
  const topMargin = details(page).getByRole("spinbutton", { name: "Top" });
  await topMargin.fill("12");
  await edit(page, "Washing machine").click();
  await expect(editor(page)).toContainText("Goes to the next dashboard");
  // There is no list, and the rule stays as it is all the same.
  await expect(shown(page)).toHaveValue("next");
  await expect(editor(page).getByRole("alert")).toContainText(
    "uses no list of dashboards"
  );
  await nameField(page).fill("Right button");
  await save(page).click();
  await expect(rule(page, "Right button")).toBeVisible();
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { ...next, name: "Right button" },
  });
  // The details kept what is not saved there.
  await expect(topMargin).toHaveValue("12");
});

test("where nothing moves a list on, a link leads to a rule that does", async ({
  page,
}) => {
  const list = [
    { id: "a", dashboardId: "day", minutes: 30 },
    { id: "b", dashboardId: "weather", minutes: null },
  ];
  const schedule = { ...KEPT, dashboardId: null, list };
  await openRules(page, [], { schedule, buttons: [UP] });
  const stuck = "Nothing moves on from here yet.";
  await expect(details(page)).toContainText(stuck);
  await details(page)
    .getByRole("button", { name: "Add a rule for the next dashboard" })
    .press("Enter");
  await expect(shown(page)).toHaveValue("next");
  await expect(howLong(page)).toHaveCount(0);
  await expect(editor(page)).toContainText("all rules that run end");
  await onButton(page).click();

  // An end that was typed for a dashboard does not go with a step in the list.
  await shown(page).selectOption("Weather");
  await howLong(page).selectOption("For some minutes");
  await minutes(page).fill("25");
  await shown(page).selectOption("The previous dashboard of the list");
  await expect(howLong(page)).toHaveCount(0);
  await expect(editor(page).getByRole("alert")).toHaveCount(0);
  await shown(page).selectOption("Weather");
  await expect(minutes(page)).toHaveValue("25");
  const previous = "The previous dashboard of the list";
  await shown(page).selectOption(previous);
  await expect(nameField(page)).toHaveValue(previous);
  await save(page).click();

  await expect(edit(page, previous)).toBeFocused();
  expect(await lastCall(page, SET)).toMatchObject({
    rule: { show: { move: "previous" }, forMinutes: null, until: null },
  });
  await expect(rule(page, previous)).toContainText(
    "Goes to the previous dashboard"
  );
  await expect(details(page)).not.toContainText(stuck);
  // One that is turned off moves nothing.
  await turn(page, previous).click();
  await expect(details(page)).toContainText(stuck);

  const timed = [list[0], { ...list[1], minutes: 10 }];
  await changeDisplay(page, "hallway", {
    schedule: { ...schedule, list: timed },
  });
  await expect(details(page)).toContainText("about 72 pictures a day");

  // Somebody else changes the end that a step takes away.
  await setRules(page, [LAUNDRY]);
  await edit(page, "Washing machine").click();
  await shown(page).selectOption("The next dashboard of the list");
  await expect(editor(page).getByRole("alert")).toHaveCount(0);
  await setRules(page, [{ ...LAUNDRY, forMinutes: 30 }]);
  await expect(editor(page).getByRole("alert")).toContainText(
    "This rule was changed meanwhile."
  );
  await expect(editor(page)).toContainText(
    "Stored now: Shows Weather for 30 minutes"
  );
});

test("it fits a phone in German", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDisplays(page, {
    language: "de",
    settings: "Einstellungen öffnen",
  });
  const long =
    "When the washing machine in the cellar has finished and nobody is at home";
  await setRules(
    page,
    [
      { ...LAUNDRY, name: long },
      { ...MORNING, name: "Donaudampfschifffahrtsgesellschaft".repeat(2) },
      DAMAGED,
    ],
    {
      schedule: KEPT,
      running: RUNNING,
      pause: { until: null },
      buttons: [UP, { ...DOWN, name: "Donaudampfschifffahrt".repeat(3) }],
    }
  );
  await expect(
    section(page).getByRole("button", { name: "Regel hinzufügen" })
  ).toBeVisible();
  for (const text of ["Regeln", "Läuft gerade", "Weather bis 18:30"]) {
    await expect(section(page)).toContainText(text);
  }
  for (const button of await section(page).getByRole("button").all()) {
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await section(page).locator("li button[aria-haspopup]").nth(1).click();
  const content = page.locator("ods-confirm-dialog .content");
  expect(
    await content.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
  await page.keyboard.press("Escape");
  const settingsPage = page.locator("ods-settings .settings");
  expect(
    await settingsPage.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);

  await section(page)
    .getByRole("button", { name: `Bearbeiten: ${long}` })
    .click();
  const name = editor(page).getByRole("textbox", { name: "Name" });
  await expect(name).toHaveValue(long);
  await expect(editor(page)).toContainText(/Zeigt Weather/);
  expect(
    await settingsPage.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
  await editor(page)
    .getByRole("button", { name: "Eine Taste an diesem Display" })
    .click();
  const buttons = page.getByRole("dialog", { name: "Welche Taste?" });
  await expect(buttons).toBeInViewport({ ratio: 1 });
  await expect(choice(page, /^Donau/)).toBeInViewport({ ratio: 1 });
  expect(
    await buttons.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
  await page.keyboard.press("Escape");
  await name.fill("");
  await expect(editor(page)).toContainText("Gib einen Namen");
  await editor(page).getByRole("button", { name: "Remove" }).click();
  await expect(editor(page)).toContainText("Wähle mindestens eine Sache");
  await editor(page).getByRole("spinbutton").fill("");
  await expect(editor(page)).toContainText("Gib ganze Minuten ein");
  for (const control of await editor(page)
    .locator("button, select, input, ha-button")
    .all()) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  expect(
    await settingsPage.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
});
