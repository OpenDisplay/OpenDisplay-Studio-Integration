import { expect, test, type Page } from "@playwright/test";
import {
  DAY,
  details,
  DRAFT,
  KEPT,
  NOW,
  openDisplays,
  SMALL,
  WEATHER,
} from "./displays-helpers";
import {
  callCount,
  changeDisplay,
  finishCommands,
  lastCall,
  onCommand,
} from "./helpers";

/** The page where the dashboards that take turns on a display are chosen. */

const SET = "opendisplay_studio/set_display_schedule";
const LIST = [
  { id: "a", dashboardId: "day", minutes: 30 },
  { id: "b", dashboardId: "draft", minutes: 20 },
  { id: "c", dashboardId: "weather", minutes: null },
];
const IN_TURN = { ...KEPT, dashboardId: null, list: LIST };
const RUNNING = {
  kind: "rule",
  ruleId: "r",
  dashboardId: "weather",
  endsAt: "2026-12-24T18:28:00+00:00",
};
const NEXT = {
  id: "next",
  name: "Next",
  enabled: true,
  triggers: [{ trigger: "sun" }],
  show: { move: "next" },
  forMinutes: null,
  until: null,
  urgent: false,
};
const CHANGED = "This was changed elsewhere meanwhile.";
const BEGINS = "shows this list instead of its usual dashboard";
const ENDS_RULES = "all rules that run end";

const editor = (page: Page) => page.locator("ods-list-page");
/** A control of a row. Its name has the number of the row, whatever that is. */
const named = (what: string, dashboard: string): RegExp =>
  new RegExp(`^${what}: \\d+\\. ${dashboard.replace(/[()]/g, "\\$&")}$`);
const button = (page: Page, name: string, of?: string) =>
  editor(page).getByRole("button", {
    name: of === undefined ? name : named(name, of),
    exact: true,
  });
const dashboard = (page: Page, place: number) =>
  editor(page).getByRole("combobox", { name: `Dashboard ${place}` });
const amount = (page: Page, name: string) =>
  editor(page).getByRole("spinbutton", { name: named("How long", name) });
const unit = (page: Page, name: string) =>
  editor(page).getByRole("combobox", { name: named("Unit", name) });
const save = (page: Page) =>
  editor(page).locator("ha-button", { hasText: /^\s*Sav/ });
const edit = (page: Page) =>
  details(page).getByRole("button", { name: "Edit the list" });

const openPage = async (page: Page, schedule: object = IN_TURN) => {
  await openDisplays(page);
  await changeDisplay(page, "hallway", { schedule });
  await edit(page).click();
  await expect(
    editor(page).getByRole("heading", { name: "Edit the list" })
  ).toBeFocused();
};

/** Presses Escape and answers the question that comes. */
const leave = async (page: Page, isAgreed: boolean): Promise<string> => {
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    return isAgreed ? dialog.accept() : dialog.dismiss();
  });
  await page.keyboard.press("Escape");
  return question;
};

test("a list is made with the keyboard and stored with one command", async ({
  page,
}) => {
  await openDisplays(page, { dashboards: [DAY, WEATHER] });
  await changeDisplay(page, "hallway", { schedule: KEPT });
  await details(page)
    .getByRole("button", { name: "Show several in turn" })
    .press("Enter");
  await expect(dashboard(page, 1)).toHaveValue("day");
  await expect(amount(page, "My day")).toHaveValue("30");
  await expect(editor(page)).toContainText("needs at least 2 dashboards");
  await expect(editor(page)).toContainText(BEGINS);
  await expect(save(page)).toHaveAttribute("disabled");

  await button(page, "Add a dashboard").press("Enter");
  await expect(dashboard(page, 2)).toBeFocused();
  await expect(unit(page, "Weather").getByRole("option")).toHaveText([
    "minutes",
    "hours",
    "Until a rule moves on",
  ]);
  // At the top only the way down is left.
  await button(page, "Move up", "Weather").press("Enter");
  await expect(button(page, "Move down", "Weather")).toBeFocused();
  await expect(dashboard(page, 1)).toHaveValue("weather");
  await amount(page, "Weather").fill("20");
  const pictures = "about 58 pictures a day";
  await expect(editor(page)).toContainText(pictures);
  await changeDisplay(page, "hallway", { power: "external" });
  await expect(editor(page)).not.toContainText("pictures a day");
  await changeDisplay(page, "hallway", { power: "unknown" });
  await expect(editor(page)).toContainText(pictures);
  expect(await callCount(page, SET)).toBe(0);

  await onCommand(page, SET, "wait");
  await amount(page, "Weather").press("Enter");
  await amount(page, "Weather").press("Enter");
  await expect(save(page)).toHaveText(/Saving/);
  await finishCommands(page);
  await expect(editor(page)).toHaveCount(0);
  await expect(edit(page)).toBeFocused();
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    dashboardId: null,
    list: [
      { dashboardId: "weather", minutes: 20 },
      { dashboardId: "day", minutes: 30 },
    ],
  });
  expect(await callCount(page, SET)).toBe(1);
});

test("each row says what is wrong with it, and nothing is lost unasked", async ({
  page,
}) => {
  await openPage(page);
  await expect(editor(page)).toContainText("This one is passed over while");
  const row = editor(page).getByRole("listitem").first();
  const needsRule = "This needs a rule that goes to the next dashboard.";
  await unit(page, "My day").selectOption("Until a rule moves on");
  await expect(amount(page, "My day")).toHaveCount(0);
  await expect(row).toContainText(needsRule);
  await expect(row).toContainText("you can add one on the page");
  // Those that are off fill the display all the same.
  const isOff = { ...NEXT, enabled: false };
  const twenty = Array.from({ length: 20 }, (_, id) => ({ ...isOff, id }));
  await changeDisplay(page, "hallway", { rules: twenty });
  await expect(row).toContainText(`${needsRule} A display can have at most 20`);
  await expect(row).not.toContainText("you can add one");
  await changeDisplay(page, "hallway", { rules: [NEXT] });
  await expect(row).not.toContainText(needsRule);
  await unit(page, "My day").selectOption("minutes");

  await amount(page, "My day").fill("");
  await expect(row).toContainText("a whole number from 1 to 10,080");
  await amount(page, "My day").fill("10");
  await expect(row).toContainText(
    "My day: 10 minutes is shorter than the shortest interval of this display, 15 minutes."
  );
  await expect(save(page)).toHaveAttribute("disabled");
  // The interval was changed elsewhere, or the power of the display.
  await changeDisplay(page, "hallway", {
    schedule: { ...IN_TURN, minimumMinutes: 10 },
  });
  await expect(row.getByRole("alert")).toHaveCount(0);
  await expect(save(page)).not.toHaveAttribute("disabled");

  // The row that has the focus goes away, and in the end all of them.
  await button(page, "Remove", "Weather").press("Enter");
  const removeDraft = button(page, "Remove", "Half done (draft)");
  await expect(removeDraft).toBeFocused();
  await removeDraft.press("Enter");
  await button(page, "Remove", "My day").press("Enter");
  await expect(button(page, "Add a dashboard")).toBeFocused();
  // With 19 entries there is room for one more.
  const many = Array.from({ length: 19 }, (_, place) => ({
    ...LIST[0],
    id: `m${place}`,
  }));
  await leave(page, true);
  await changeDisplay(page, "hallway", {
    schedule: { ...IN_TURN, list: many },
  });
  await edit(page).click();
  await button(page, "Add a dashboard").click();
  await expect(editor(page).getByRole("listitem")).toHaveCount(20);
  await expect(button(page, "Add a dashboard")).toHaveAccessibleDescription(
    "A list can have at most 20 dashboards."
  );
  await button(page, "Add a dashboard").click({ force: true });
  await expect(editor(page).getByRole("listitem")).toHaveCount(20);

  expect(await leave(page, false)).toContain("is not saved");
  await expect(editor(page)).toBeVisible();
  await leave(page, true);
  await expect(edit(page)).toBeFocused();
  expect(await callCount(page, SET)).toBe(0);
});

test("a turn that is too short is solved with one of two buttons, and stored in one command", async ({
  page,
}) => {
  await openPage(page);
  const rows = editor(page).getByRole("listitem");
  const allow = "Allow updates every 5 minutes";
  await amount(page, "My day").fill("5");
  await amount(page, "Half done (draft)").fill("7");
  await expect(editor(page).getByText("the battery sooner")).toHaveCount(1);
  await expect(rows.first()).toContainText("the battery sooner");
  await button(page, `2. Half done (draft): ${allow}`).press("Enter");
  await expect(amount(page, "Half done (draft)")).toBeFocused();
  await expect(editor(page)).toContainText(
    "the shortest interval of this display becomes 5 minutes"
  );
  await expect(editor(page).getByRole("alert")).toHaveText(
    "A shortest interval below 15 minutes empties the battery sooner."
  );
  // Given up, nothing of it was sent.
  await leave(page, true);
  await expect(edit(page)).toBeFocused();
  expect(await callCount(page, SET)).toBe(0);

  await edit(page).click();
  await amount(page, "My day").fill("5");
  await amount(page, "Half done (draft)").fill("7");
  await button(page, "1. My day: Show it for 15 minutes").click();
  await expect(amount(page, "My day")).toHaveValue("15");
  await expect(amount(page, "My day")).toBeFocused();
  await expect(save(page)).toHaveAttribute("disabled");
  await button(page, `2. Half done (draft): ${allow}`).click();
  await save(page).click();
  await expect(edit(page)).toBeFocused();
  expect(await callCount(page, SET)).toBe(1);
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    dashboardId: null,
    list: [{ ...LIST[0], minutes: 15 }, { ...LIST[1], minutes: 7 }, LIST[2]],
    minimumMinutes: 5,
  });
});

test("saving says before what it does to the usual dashboard, rules and updates", async ({
  page,
}) => {
  // In use already: editing it ends no rule.
  await openPage(page);
  await changeDisplay(page, "hallway", { running: RUNNING });
  await expect(editor(page)).not.toContainText(ENDS_RULES);
  await expect(editor(page)).not.toContainText(BEGINS);

  await changeDisplay(page, "hallway", {
    schedule: { ...KEPT, automatic: false, list: LIST },
  });
  await expect(editor(page)).toContainText(BEGINS);
  await expect(editor(page)).toContainText(ENDS_RULES);
  await expect(editor(page)).toContainText("“Keep up to date” is off");
  const message = { kind: "message", endsAt: RUNNING.endsAt };
  await changeDisplay(page, "hallway", { running: message });
  await expect(editor(page)).toContainText("When you save, the message ends");
  await expect(editor(page)).not.toContainText("A rule runs now");
  await page.keyboard.press("Escape");
  // Nothing has to be edited to use a list again that was only kept.
  await edit(page).click();
  await expect(editor(page)).not.toContainText(CHANGED);
  await save(page).click();

  await expect(edit(page)).toBeFocused();
  await expect(details(page)).toContainText("List of 3 dashboards");
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    dashboardId: null,
    list: LIST,
  });
});

test("the end of a rule is noticed without news", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await openPage(page, { ...KEPT, list: LIST });
  await changeDisplay(page, "hallway", { running: RUNNING });
  await expect(editor(page)).toContainText(ENDS_RULES);
  await page.clock.setFixedTime(new Date(RUNNING.endsAt));
  await page.clock.runFor(10 * 60_000);
  await expect(editor(page)).not.toContainText(ENDS_RULES);
});

test("what happens to the list elsewhere loses no input", async ({ page }) => {
  await openPage(page);
  const swapped = { ...IN_TURN, list: [LIST[2], LIST[0]] };
  await changeDisplay(page, "hallway", { schedule: swapped });
  await expect(dashboard(page, 1)).toHaveValue("weather");
  await expect(editor(page)).not.toContainText(CHANGED);

  await amount(page, "My day").fill("45");
  await changeDisplay(page, "hallway", { turn: { entryId: "a" } });
  await expect(editor(page)).not.toContainText(CHANGED);
  await changeDisplay(page, "hallway", { schedule: IN_TURN });
  await expect(editor(page).getByRole("alert")).toContainText(CHANGED);
  await expect(amount(page, "My day")).toHaveValue("45");
  await changeDisplay(page, "hallway", { schedule: swapped });
  await expect(editor(page)).not.toContainText(CHANGED);
  // Somebody chooses a single dashboard.
  await changeDisplay(page, "hallway", {
    schedule: { ...swapped, dashboardId: "day" },
  });
  await expect(editor(page).getByRole("alert")).toContainText(CHANGED);
  await expect(editor(page)).toContainText(BEGINS);

  await page.evaluate(() => window.__ODS_E2E__.connection.lose());
  await expect(editor(page)).toContainText("What you entered stays here.");
  await expect(save(page)).toHaveAttribute("disabled");
  await amount(page, "My day").press("Enter");
  expect(await callCount(page, SET)).toBe(0);
  await page.evaluate(() => window.__ODS_E2E__.connection.restore());
  await save(page).click();
  await expect(editor(page)).toHaveCount(0);
  expect(await lastCall(page, SET)).toMatchObject({
    dashboardId: null,
    list: [LIST[2], { ...LIST[0], minutes: 45 }],
  });
});

test("a list without an answer is stored once, and what was typed since stays", async ({
  page,
}) => {
  const sent = [LIST[0], LIST[2], { dashboardId: "day", minutes: 30 }];
  const stored = {
    ...IN_TURN,
    list: [...sent.slice(0, 2), { ...sent[2], id: "n" }],
  };
  await openPage(page, { ...IN_TURN, list: [LIST[0], LIST[2]] });
  await button(page, "Add a dashboard").click();
  await onCommand(page, SET, "drop");
  await save(page).click();
  await expect(editor(page).getByRole("alert")).toContainText("No answer came");
  await button(page, "Move up", "My day").last().click();
  await changeDisplay(page, "hallway", { schedule: stored });
  await expect(editor(page).getByRole("alert")).toHaveCount(0);
  await save(page).click();
  await expect(editor(page)).toHaveCount(0);
  expect((await lastCall(page, SET))?.list).toEqual([
    stored.list[0],
    stored.list[2],
    stored.list[1],
  ]);

  // Without anything typed since, the page is done as soon as the news come.
  await edit(page).click();
  await button(page, "Remove", "Weather").click();
  await onCommand(page, SET, "drop");
  await save(page).click();
  await expect(editor(page).getByRole("alert")).toContainText("No answer came");
  await changeDisplay(page, "hallway", {
    schedule: { ...IN_TURN, list: [stored.list[0], stored.list[2]] },
  });
  await expect(editor(page)).toHaveCount(0);
  await expect(details(page).getByRole("alert")).toHaveCount(0);
});

test("a refused list says why until it is another one", async ({ page }) => {
  await openPage(page);
  await dashboard(page, 1).selectOption("weather");
  await onCommand(page, SET, { code: "dashboard_draft" });
  await save(page).click();
  const alert = editor(page).getByRole("alert");
  await expect(alert).toContainText(
    "One of the dashboards that you added cannot be used. This dashboard is a draft."
  );
  await dashboard(page, 1).selectOption("day");
  await expect(alert).toHaveCount(0);

  await amount(page, "My day").fill("40");
  await onCommand(page, SET, { code: "turn_too_short" });
  await save(page).click();
  await expect(alert).toContainText("would be over before the display");
  await expect(amount(page, "My day")).toHaveValue("40");
  // Given up here, it is not said again in the details.
  await leave(page, true);
  await expect(edit(page)).toBeFocused();
  await expect(details(page).getByRole("alert")).toHaveCount(0);
});

test("a dashboard that begins anew is not taken for the old one when that is refused", async ({
  page,
}) => {
  const list = [LIST[2], LIST[0]];
  await openPage(page, { ...IN_TURN, list });
  await changeDisplay(page, "hallway", { turn: { entryId: "a" } });
  await button(page, "Remove", "My day").click();
  await button(page, "Add a dashboard").click();
  await expect(dashboard(page, 2)).toHaveValue("day");
  await onCommand(page, SET, { code: "dashboard_broken" });
  await save(page).click();
  await expect(editor(page).getByRole("alert")).toContainText(
    "This dashboard is broken and cannot be shown."
  );
  await expect(save(page)).toBeVisible();
});

test("the page of a list goes away with its display, and says what is lost", async ({
  page,
}) => {
  await openPage(page);
  await amount(page, "My day").fill("45");
  await page.evaluate(() => window.__ODS_E2E__.setDevices(["kitchen"], []));
  await changeDisplay(page, "kitchen", {});
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator("ods-settings-displays .notice")).toHaveText(
    "Hallway display is no longer in Home Assistant. What you had not saved for it is lost."
  );
});

test("the page of a list fits a phone in German", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const long = { ...WEATHER, name: "Wochenvorhersage-Donaudampfschifffahrt" };
  await openDisplays(page, {
    dashboards: [DAY, long, DRAFT, SMALL],
    language: "de",
    settings: "Einstellungen öffnen",
  });
  await changeDisplay(page, "hallway", {
    schedule: { ...KEPT, automatic: false, list: LIST },
    running: RUNNING,
  });
  await details(page).getByRole("button", { name: "Liste bearbeiten" }).click();
  await editor(page)
    .getByRole("spinbutton", { name: "Wie lange: 1. My day" })
    .fill("5");
  await expect(editor(page)).toContainText("My day: Zu kurz (5 Minuten).");
  await expect(editor(page)).toContainText("statt seines üblichen Dashboards");
  const remove = button(page, "Entfernen", long.name);
  await remove.scrollIntoViewIfNeeded();
  await expect(remove).toBeInViewport({ ratio: 1 });

  const body = page.locator("ods-settings .settings");
  expect(
    await body.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
});
