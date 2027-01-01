import { expect, test, type Page } from "@playwright/test";
import { back, DAY, KEPT, NOW, openDisplays, row } from "./displays-helpers";
import {
  callCount,
  changeDisplay,
  changeHealth,
  lastCall,
  openWithDashboards,
  setLastSends,
} from "./helpers";

/** What needs attention, in the list of displays, in the details and in the list of dashboards. */

const HALL = "Hallway display";
const KITCHEN = "Kitchen e-paper";
const BOTH = ["hallway", "kitchen"];
const FAILED = "The last update failed";
const OLD = "Home Assistant does not tell Studio about the displays right now";
const HANDED_OVER = "Last sent: 18:15 (not confirmed)";
const CONFIRMED = {
  sendId: "a",
  at: "2026-12-24T18:10:00Z",
  dashboardId: "day",
  dashboardName: "My day",
  picture: "kept",
};
const NEWER = {
  id: "b",
  at: "2026-12-24T18:15:00Z",
  endedAt: null,
  dashboardId: "weather",
  dashboardName: "Weather",
  cause: "person",
  detail: null,
  result: "queued",
  reason: null,
  words: null,
  count: 1,
  picture: "kept",
};
const LAST = { sendId: "b", at: NEWER.at, dashboardId: "weather" };

const tab = (page: Page) => page.locator("ods-settings-displays");
const condition = (page: Page) => page.locator("ods-display-condition");
const names = (page: Page) => page.locator("ods-display-overview .name");
const wayIn = (page: Page) =>
  page.locator(".dashboard-library").getByRole("button", { name: "Displays" });
const asked = (page: Page) =>
  callCount(page, "opendisplay_studio/sent_picture");

/** The first send has a picture without a turn, the second one that is turned. */
const keepBoth = async (page: Page, deviceId: string) => {
  const sends = [NEWER, { id: "a", at: CONFIRMED.at, picture: "kept" }];
  await setLastSends(page, deviceId, sends);
  await page.evaluate((id) => {
    window.__ODS_E2E__.lastSends.setPicture(id, "b", { rotation: 90 });
  }, deviceId);
};
/** Only the picture of the first send is drawn without a turn. */
const expectFirstPicture = async (page: Page) => {
  const images = condition(page).locator("image");
  await expect(images).toHaveCount(1);
  await expect(images).toHaveAttribute("transform", /rotate\(0\)/);
};
const setNeverReached = (page: Page, displays: string[]) =>
  page.evaluate(
    (list) => window.__ODS_E2E__.health.setNeverReached(list),
    displays
  );

test("what was dropped does not take the place of what was confirmed", async ({
  page,
}) => {
  await openDisplays(page, { devices: BOTH });
  await keepBoth(page, "kitchen");
  await changeHealth(page, "kitchen", {
    lastConfirmed: CONFIRMED,
    waiting: NEWER,
  });
  await changeDisplay(page, "hallway", {
    schedule: KEPT,
    pause: { until: null },
  });

  await expect(row(page, KITCHEN).locator("image")).toHaveCount(1);
  await row(page, KITCHEN).click();
  await expectFirstPicture(page);
  await expect(condition(page)).toContainText("Last update: 18:10 · My day");
  await expect(condition(page)).toContainText("The display is asleep");

  const reason = "expired";
  const endedAt = "2026-12-24T18:19:00Z";
  await changeHealth(page, "kitchen", {
    waiting: null,
    lastProblem: { ...NEWER, result: "dropped", reason, endedAt },
  });
  await expect(condition(page)).toContainText(
    "Did not reach the display: it did not wake up in time"
  );
  const time = condition(page).locator("time");
  await expect(time).toHaveAttribute("datetime", endedAt);
  await expect(condition(page)).toContainText("Last update: 18:10 · My day");
  await expectFirstPicture(page);

  await back(page).click();
  await expect(row(page, KITCHEN)).toContainText(FAILED);
  await expect(row(page, HALL)).toContainText("Paused until you resume");
  await expect(row(page, HALL)).not.toContainText("attery");
  // The row stays where it was as long as the user looks at the list.
  await expect(names(page)).toHaveText([HALL, KITCHEN]);
  await page.getByRole("tab", { name: "Fonts" }).click();
  await page.getByRole("tab", { name: "Displays" }).click();
  await expect(names(page)).toHaveText([KITCHEN, HALL]);
});

test("a picture that was only handed over never counts as arrived", async ({
  page,
}) => {
  await openDisplays(page);
  await keepBoth(page, "hallway");
  const changedByOthersAt = "2026-12-24T18:17:00Z";
  await changeDisplay(page, "hallway", { lastDeliveredAt: NEWER.at });
  await changeHealth(page, "hallway", {
    lastConfirmed: { ...CONFIRMED, changedByOthersAt },
    lastHandedOver: { ...CONFIRMED, ...LAST, changedByOthersAt },
  });

  await expect(condition(page)).toContainText("Last update: 18:10 · My day");
  await expect(condition(page)).toContainText(HANDED_OVER);
  await expect(condition(page).getByText("(18:17)")).toHaveCount(1);
  await expectFirstPicture(page);

  // Home Assistant restarts. It then only knows the time of the second one.
  await changeHealth(page, "hallway", {
    lastConfirmed: { ...CONFIRMED, picture: "restarted" },
    lastHandedOver: null,
  });
  await expect(condition(page)).toContainText("Last update: 18:10 · My day");
  await expect(condition(page)).toContainText(HANDED_OVER);
  await expect(condition(page)).toContainText(
    "Studio keeps pictures only until Home Assistant restarts"
  );

  await changeHealth(page, "hallway", {
    lastConfirmed: { ...CONFIRMED, picture: null },
  });
  await expect(condition(page)).toContainText("There is no picture of it");
  await changeHealth(page, "hallway", {
    lastConfirmed: null,
    lastHandedOver: { ...CONFIRMED, ...LAST },
  });
  await expect(condition(page).getByRole("img")).toBeVisible();
  await expect(condition(page)).toContainText(HANDED_OVER);
  await expect(condition(page)).not.toContainText("Last update");
});

test("the condition follows, and says when it may be old", async ({ page }) => {
  await openDisplays(page);
  await changeDisplay(page, "hallway", { lastDeliveredAt: NEWER.at });
  const level = (percent: number) =>
    changeHealth(page, "hallway", {
      battery: { level: percent, isLow: false, isMarkShown: true },
    });
  await level(57);
  await expect(condition(page)).toContainText("57 %");
  await level(56);
  await expect(condition(page)).toContainText("56 %");
  await expect(tab(page)).not.toContainText(OLD);

  await page.evaluate(() => window.__ODS_E2E__.connection.lose());
  await expect(tab(page)).toContainText(OLD);
  await expect(condition(page)).toContainText("56 %");
  await page.evaluate(() => window.__ODS_E2E__.connection.restore());
  await expect(tab(page)).not.toContainText(OLD);
});

test("the displays come without a word about their condition", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await openWithDashboards(page, [DAY], { devices: BOTH });
  await page.evaluate(() => window.__ODS_E2E__.health.refuse(true));
  await changeDisplay(page, "hallway", { lastDeliveredAt: NEWER.at });
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("tab", { name: "Displays" }).click();

  await expect(names(page)).toHaveText([HALL, KITCHEN]);
  await expect(tab(page)).toContainText(OLD);
  await expect(row(page, HALL)).toContainText(HANDED_OVER);
  await expect(row(page, HALL)).not.toContainText("Last update");
});

test("small pictures are asked for once", async ({ page }) => {
  await openDisplays(page, { devices: BOTH });
  await setLastSends(page, "kitchen", [{ id: "a", picture: "kept" }]);
  await changeHealth(page, "kitchen", { lastConfirmed: CONFIRMED });
  // The backend no longer has this one, whatever it told before.
  await changeHealth(page, "hallway", { lastConfirmed: CONFIRMED });
  const image = row(page, KITCHEN).locator("image");
  await expect(image).toHaveCount(1);
  await expect.poll(() => asked(page)).toBe(2);

  await changeHealth(page, "kitchen", { signal: -70 });
  // The large picture is another one.
  await row(page, KITCHEN).click();
  await expect(condition(page).locator("image")).toHaveCount(1);
  expect(await asked(page)).toBe(3);
  await expect
    .poll(() => lastCall(page, "opendisplay_studio/sent_picture"))
    .not.toHaveProperty("small");
  await back(page).click();
  await expect(image).toHaveCount(1);
  expect(await asked(page)).toBe(3);

  const lastConfirmed = { ...CONFIRMED, picture: "no_room" };
  await changeHealth(page, "kitchen", { lastConfirmed });
  await expect(image).toHaveCount(0);
});

test("displays that were never reached are named once", async ({ page }) => {
  const LONG = "Upstairs_landing_beside_the_big_window_and_the_stairs";
  await page.setViewportSize({ width: 360, height: 740 });
  await openDisplays(page, { devices: [] });
  const links = tab(page).getByRole("link", { name: "Open integrations" });
  await expect(tab(page)).toContainText("Studio found no display");
  await setNeverReached(page, ["Attic", LONG]);

  await expect(tab(page)).toContainText(
    `Set up, but never reached: Attic, ${LONG}`
  );
  await expect(tab(page)).not.toContainText("Studio found no display");
  await expect(links).toHaveCount(1);
  const body = page.locator("ods-settings .settings");
  expect(
    await body.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
});

test("the list of dashboards counts the displays and leads to them", async ({
  page,
}) => {
  const listening = () =>
    page.evaluate(() => {
      const { displays, health } = window.__ODS_E2E__;
      return [displays.listening, health.listening];
    });
  await openWithDashboards(page, [DAY], { devices: BOTH });
  const count = page.locator(".dashboard-attention");
  await expect(wayIn(page)).toHaveAccessibleName("Displays");
  await expect(count).toHaveCount(0);
  // One is only known from its health, and the other has two reasons.
  await changeHealth(page, "hallway", { isReachable: false });
  await changeHealth(page, "kitchen", { isReachable: false });
  await changeDisplay(page, "kitchen", { marginsError: "margins" });

  await expect(count).toHaveText("2");
  await expect(wayIn(page)).toHaveAccessibleName("Displays: 2 need attention");
  await wayIn(page).focus();
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText([HALL, KITCHEN]);
  await expect(row(page, HALL)).toContainText("Not reachable by Bluetooth");
  await expect(page.getByRole("tab", { name: "Displays" })).toBeFocused();
  await expect.poll(listening).toEqual([1, 1]);
  await page.getByRole("tab", { name: "Fonts" }).click();
  await expect.poll(listening).toEqual([0, 0]);
  await page.getByRole("button", { name: "Back to dashboards" }).click();
  await expect(wayIn(page)).toBeFocused();
});
