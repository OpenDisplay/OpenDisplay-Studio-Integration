import { expect, test, type Page } from "@playwright/test";
import {
  details,
  KEPT,
  NOW,
  openDisplays,
  row,
  WEATHER,
} from "./displays-helpers";
import { callCount, changeDisplay, lastCall, onCommand } from "./helpers";

/** A display that shows several dashboards in turn. */

const SET = "opendisplay_studio/set_display_schedule";
const LIST = [
  { id: "a", dashboardId: "day", minutes: 30 },
  { id: "b", dashboardId: "draft", minutes: 10 },
  { id: "c", dashboardId: "weather", minutes: null },
];
const IN_TURN = {
  ...KEPT,
  dashboardId: null,
  minimumMinutes: 10,
  list: LIST,
};
const TURN = { entryId: "a", endsAt: "2026-12-24T18:40:00+00:00" };

const list = (page: Page) => details(page).locator("ods-display-list");
const usual = (page: Page) =>
  details(page).getByRole("combobox", { name: "Usual dashboard" });
const again = (page: Page) =>
  list(page).getByRole("button", { name: "Use the list again" });

const openList = async (page: Page) => {
  await page.clock.install({ time: NOW });
  await openDisplays(page);
  await changeDisplay(page, "hallway", { schedule: IN_TURN, turn: TURN });
};

test("the details say what takes turns, what is shown now and what is passed over", async ({
  page,
}) => {
  await openList(page);
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveText([
    /My day\s+30 minutes\s+Its turn now, until 18:40/,
    /Half done \(draft\)\s+10 minutes\s+This one is passed over while/,
    /Weather\s+Until a rule moves on/,
  ]);
  await expect(list(page).locator("[aria-current=true]")).toHaveCount(1);
  await expect(usual(page)).toHaveCount(0);
  // No news come at the end of the turn, as while the connection is lost.
  await page.clock.setFixedTime(new Date(TURN.endsAt));
  await page.clock.runFor(20 * 60_000);
  await expect(rows.first()).toHaveText(/Its turn now\s*$/);

  expect(await callCount(page, SET)).toBe(0);
  await details(page).getByRole("switch", { name: "Keep up to date" }).click();
  await expect(list(page)).toContainText("does not go on by itself");
  await expect(list(page).locator("[aria-current=true]")).toHaveCount(0);
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    automatic: false,
  });

  const deleted = [{ id: "a", dashboardId: "gone", minutes: 30 }];
  await changeDisplay(page, "hallway", {
    schedule: { ...IN_TURN, list: deleted },
  });
  await expect(list(page)).toContainText("None of these can be shown.");
});

test("the overview says how many take turns", async ({ page }) => {
  await openDisplays(page, { devices: ["hallway", "kitchen"] });
  await changeDisplay(page, "hallway", { schedule: IN_TURN, turn: TURN });

  await expect(row(page, "Hallway display")).toContainText(
    "List of 3 dashboards · Turn: My day until 18:40"
  );
});

test("only a chosen dashboard takes the place of the list, and the list comes back", async ({
  page,
}) => {
  await openList(page);
  const showOne = list(page).getByRole("button", { name: "Show only one" });
  await showOne.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  expect(await callCount(page, SET)).toBe(0);
  // A press that just closed the choices does not open them again.
  await page.clock.setFixedTime(new Date(NOW.getTime() + 1000));
  await page.keyboard.press("Enter");
  await expect(
    list(page).getByRole("button", { name: "My day" })
  ).toBeFocused();
  await list(page).getByRole("button", { name: "Weather" }).press("Enter");

  await expect(usual(page)).toHaveValue(WEATHER.id);
  await expect(again(page)).toBeFocused();
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    dashboardId: "weather",
  });

  await page.keyboard.press("Enter");
  await expect(list(page).locator("[aria-current=true]")).toHaveCount(1);
  await expect(showOne).toBeFocused();
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    dashboardId: null,
  });
  expect(await callCount(page, SET)).toBe(2);
});

test("a list that is refused does not come back, and the page says why", async ({
  page,
}) => {
  await openDisplays(page);
  await changeDisplay(page, "hallway", { schedule: { ...KEPT, list: LIST } });
  await onCommand(page, SET, { code: "turn_too_short" });
  await again(page).focus();
  await page.keyboard.press("Enter");

  await expect(details(page).getByRole("alert")).toContainText(
    "would be over before the display may be updated again"
  );
  await expect(usual(page)).toHaveValue("day");
  await expect(again(page)).toBeFocused();
});

test("a shortest interval above the time of a dashboard asks what to change", async ({
  page,
}) => {
  await openDisplays(page);
  await changeDisplay(page, "hallway", { schedule: IN_TURN });
  await details(page).getByText("More", { exact: true }).click();
  const shortest = details(page).getByRole("combobox", {
    name: "Shortest interval",
  });
  const press = (name: string) =>
    details(page).getByRole("button", { name }).click();

  await shortest.selectOption("20 minutes");
  await expect(details(page)).toContainText(
    "Half done (draft) is set to 10 minutes, which is shorter than 20 minutes."
  );
  await press("Allow updates every 10 minutes");
  await expect(shortest).toHaveValue("10");
  await expect(shortest).toBeFocused();
  // The stored one again only ends the question.
  await shortest.selectOption("45 minutes");
  await shortest.selectOption("10 minutes");
  await expect(details(page)).not.toContainText("Not changed yet");
  expect(await callCount(page, SET)).toBe(0);

  await shortest.selectOption("2 hours");
  const longest = details(page).getByRole("combobox", {
    name: "Longest interval",
  });
  await expect(longest.locator("option:checked")).toHaveText(
    "Default (2 hours)"
  );
  // The page of the list keeps the question, and leaving the display asks.
  await list(page).getByRole("button", { name: "Edit the list" }).click();
  await page.keyboard.press("Escape");
  await expect(shortest).toHaveValue("120");
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    return dialog.dismiss();
  });
  await page.getByRole("button", { name: "Back to dashboards" }).click();
  expect(question).toContain("is not saved");

  await shortest.selectOption("45 minutes");
  await press("Show each for at least 45 minutes");
  await expect(shortest).toHaveValue("45");
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    list: [{ ...LIST[0], minutes: 45 }, { ...LIST[1], minutes: 45 }, LIST[2]],
    minimumMinutes: 45,
  });

  // One of the list can be damaged. One that is left cannot be stored as a list.
  await changeDisplay(page, "hallway", {
    schedule: { ...IN_TURN, minimumMinutes: 13, list: [LIST[1]] },
  });
  await shortest.selectOption("20 minutes");
  await expect(details(page)).toContainText("empties the battery sooner");
  await expect(details(page).getByRole("button", { name: /^Show/ })).toHaveText(
    [/Show only one/]
  );
  await press("Allow updates every 10 minutes");
  await expect(shortest).toHaveValue("10");
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    minimumMinutes: 10,
  });

  await changeDisplay(page, "hallway", {
    schedule: {
      ...IN_TURN,
      minimumMinutes: 45,
      list: LIST.map((one) => ({ ...one, minutes: 45 })),
    },
  });
  await onCommand(page, SET, { code: "save_unconfirmed" });
  await shortest.selectOption("1 hour");
  await press("Show each for at least 1 hour");
  await expect(details(page).getByRole("alert")).toContainText(
    "could not check that this was saved"
  );
  await expect(shortest).toHaveValue("45");
});

test("the details of a list fit a phone in German", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDisplays(page, {
    language: "de",
    settings: "Einstellungen öffnen",
  });
  await changeDisplay(page, "hallway", { schedule: IN_TURN, turn: TURN });
  await expect(list(page)).toContainText("Bis eine Regel weiterschaltet");
  const button = list(page).getByRole("button", { name: "Nur eins zeigen" });
  await expect(button).toBeVisible();

  const body = page.locator("ods-settings .settings");
  expect(
    await body.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
});
