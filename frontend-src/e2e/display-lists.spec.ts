import { expect, test, type Page } from "@playwright/test";
import {
  details,
  KEPT,
  NOW,
  openDisplays,
  row,
  WEATHER,
} from "./displays-helpers";
import {
  callCount,
  changeDisplay,
  finishCommands,
  lastCall,
  onCommand,
} from "./helpers";

/** A display that shows several dashboards in turn. The lists cannot be made in the panel yet. */

const SET = "opendisplay_studio/set_display_schedule";
const LIST = [
  { id: "a", dashboardId: "day", minutes: 30 },
  { id: "b", dashboardId: "draft", minutes: 10 },
  { id: "c", dashboardId: "weather", minutes: null },
];
const IN_TURN = { ...KEPT, dashboardId: null, list: LIST };
const TURN = { entryId: "a", endsAt: "2026-12-24T18:40:00+00:00" };

const list = (page: Page) => details(page).locator("ods-display-list");
const usual = (page: Page) =>
  details(page).getByRole("combobox", { name: "Usual dashboard" });
const again = (page: Page) =>
  list(page).getByRole("button", { name: "Use the list again" });

const openList = async (page: Page) => {
  await openDisplays(page);
  await changeDisplay(page, "hallway", { schedule: IN_TURN, turn: TURN });
};

test("the details say what takes turns, what is shown now and what is passed over", async ({
  page,
}) => {
  await openList(page);
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveText([
    /My day\s+30 minutes\s+Now, until 18:40/,
    /Half done \(draft\)\s+10 minutes\s+This one is passed over\./,
    /Weather\s+Until a rule moves on/,
  ]);
  await expect(list(page).locator("[aria-current=true]")).toHaveCount(1);
  await expect(usual(page)).toHaveCount(0);
  await expect(
    details(page).getByRole("switch", { name: "Keep up to date" })
  ).toBeEnabled();

  const deleted = [{ id: "a", dashboardId: "gone", minutes: 30 }];
  await changeDisplay(page, "hallway", {
    schedule: { ...IN_TURN, list: deleted },
  });
  await expect(list(page)).toContainText("None of these can be shown.");
  expect(await callCount(page, SET)).toBe(0);
});

test("the overview says how many take turns", async ({ page }) => {
  await openDisplays(page, { devices: ["hallway", "kitchen"] });
  await changeDisplay(page, "hallway", { schedule: IN_TURN, turn: TURN });

  await expect(row(page, "Hallway display")).toContainText(
    "My day until 18:40 · 3 dashboards in turn"
  );
});

test("only a chosen dashboard takes the place of the list, and the list comes back", async ({
  page,
}) => {
  await openList(page);
  await list(page).getByRole("button", { name: "Show only one" }).click();
  await page.keyboard.press("Escape");
  expect(await callCount(page, SET)).toBe(0);
  // A press that just closed the choices does not open them again.
  await page.clock.setFixedTime(new Date(NOW.getTime() + 1000));
  await list(page).getByRole("button", { name: "Show only one" }).click();
  await list(page).getByRole("button", { name: "Weather" }).click();

  await expect(usual(page)).toHaveValue(WEATHER.id);
  expect(await lastCall(page, SET)).toEqual({
    type: SET,
    device_id: "hallway",
    dashboardId: "weather",
  });

  await onCommand(page, SET, "wait");
  await again(page).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await finishCommands(page, SET);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expect
    .poll(() => lastCall(page, SET))
    .toEqual({ type: SET, device_id: "hallway", dashboardId: null });
  await expect(list(page).locator("[aria-current=true]")).toHaveCount(1);
});

test("a list that is refused does not come back, and the page says why", async ({
  page,
}) => {
  await openDisplays(page);
  await changeDisplay(page, "hallway", { schedule: { ...KEPT, list: LIST } });
  await onCommand(page, SET, { code: "turn_too_short" });
  await again(page).click();

  await expect(details(page).getByRole("alert")).toContainText(
    "would be over before the display may be updated again"
  );
  await expect(usual(page)).toHaveValue("day");
  await expect(again(page)).toBeVisible();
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
