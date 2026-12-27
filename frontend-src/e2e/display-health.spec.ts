import { expect, test, type Page } from "@playwright/test";
import { DAY, KEPT, NOW, openDisplays, row } from "./displays-helpers";
import {
  changeDisplay,
  changeHealth,
  openWithDashboards,
  setLastSends,
} from "./helpers";

/** What needs attention, in the list of displays and in the list of dashboards. */

const HALL = "Hallway display";
const KITCHEN = "Kitchen e-paper";
const BOTH = ["hallway", "kitchen"];
const LOW = { level: 12, isLow: true, isMarkShown: true };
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
const SENT = { id: "a", at: "2026-12-24T18:10:00Z", picture: "kept" };

const names = (page: Page) => page.locator("ods-display-overview .name");
const wayIn = (page: Page) =>
  page.locator(".dashboard-library").getByRole("button", { name: "Displays" });

test("what was dropped does not take the place of what was confirmed", async ({
  page,
}) => {
  await openDisplays(page, { devices: BOTH });
  await setLastSends(page, "kitchen", [SENT]);
  await changeHealth(page, "kitchen", {
    lastConfirmed: CONFIRMED,
    waiting: NEWER,
  });
  await changeDisplay(page, "hallway", {
    schedule: KEPT,
    pause: { until: null },
  });
  const summary = page.locator(".attention");

  await expect(row(page, KITCHEN).locator("image")).toHaveCount(1);
  await expect(summary).toHaveCount(0);

  const reason = "expired";
  const endedAt = "2026-12-24T18:19:00Z";
  await changeHealth(page, "kitchen", {
    waiting: null,
    lastProblem: { ...NEWER, result: "dropped", reason, endedAt },
  });

  await expect(row(page, KITCHEN)).toContainText(
    "The last picture did not arrive"
  );
  await expect(row(page, KITCHEN).locator("image")).toHaveCount(1);
  await expect(summary).toHaveText("1 needs attention");
  await expect(row(page, HALL)).toContainText("Paused until you resume");
  await expect(row(page, HALL)).not.toContainText("attery");
  // The row stays where it was as long as the user looks at the list.
  await expect(names(page)).toHaveText([HALL, KITCHEN]);
  await page.getByRole("tab", { name: "Fonts" }).click();
  await page.getByRole("tab", { name: "Displays" }).click();
  await expect(names(page)).toHaveText([KITCHEN, HALL]);
});

test("displays that were never reached are named in one line", async ({
  page,
}) => {
  await openDisplays(page, { devices: BOTH });
  await page.evaluate(() =>
    window.__ODS_E2E__.health.setNeverReached(["Attic", "Office"])
  );

  await expect(page.locator("ods-settings-displays")).toContainText(
    "Set up, but never reached: Attic, Office"
  );
});

test("the list of displays comes without a word about their condition", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await openWithDashboards(page, [DAY], { devices: BOTH });
  await page.evaluate(() => window.__ODS_E2E__.health.refuse(true));
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("tab", { name: "Displays" }).click();

  await expect(names(page)).toHaveText([HALL, KITCHEN]);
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
  await changeDisplay(page, "hallway", { battery: LOW });
  await changeDisplay(page, "kitchen", { isLoaded: false });

  await expect(count).toHaveText("2");
  await expect(wayIn(page)).toHaveAccessibleName("Displays: 2 need attention");
  await wayIn(page).click();
  await expect(names(page)).toHaveText([HALL, KITCHEN]);
  await expect.poll(listening).toEqual([1, 1]);
  await page.getByRole("tab", { name: "Fonts" }).click();
  await expect.poll(listening).toEqual([0, 0]);
});
