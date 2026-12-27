import { expect, test, type Page } from "@playwright/test";
import { details, KEPT, NOW, openDisplays, row } from "./displays-helpers";
import { changeDisplay } from "./helpers";

/** What a display shows later today, as far as Studio knows. */

const at = (
  time: string,
  dashboardId: string | null,
  cause: string,
  more = {}
) => ({ at: `2026-12-24T${time}:00+00:00`, dashboardId, cause, ...more });
const ITEMS = [
  at("18:30", "weather", "rule", { ruleName: "Evening" }),
  at("20:00", "day", "rule_ended"),
  at("21:00", "weather", "rule", { ruleName: "Late" }),
  at("21:00", "day", "rule_ended"),
];
const RULE = {
  id: "evening",
  name: "Evening",
  enabled: true,
  triggers: [{ trigger: "time", at: "18:30" }],
  show: { dashboardId: "weather" },
  forMinutes: 90,
  until: null,
  urgent: false,
};
const validUntil = "2026-12-25T00:00:00+00:00";
const WITH_RULE = {
  schedule: KEPT,
  rules: [RULE],
  coming: { items: ITEMS, validUntil },
};

const coming = (page: Page) => details(page).locator("ods-display-coming");
const lines = (page: Page) => coming(page).getByRole("listitem");

test("the details list the next changes, all of them if asked, and drop what is over", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  await openDisplays(page);
  await expect(coming(page)).not.toContainText("Later today");
  await changeDisplay(page, "hallway", WITH_RULE);

  const first = /^\s*18:30\s+Weather\s+\(rule Evening\)\s*$/;
  await expect(lines(page)).toHaveText([
    first,
    /back to My day/,
    /\(rule Late/,
  ]);
  await expect(coming(page)).toContainText(
    "Rules that wait for something else are not listed."
  );
  const all = coming(page).getByRole("button", { name: "Show all 4" });
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(lines(page)).toHaveCount(4);

  // News keep it open, and the focus where it is, also if few are left.
  const cut = { items: ITEMS.slice(0, 3), validUntil, isCut: true };
  await changeDisplay(page, "hallway", { coming: cut });
  await expect(lines(page)).toHaveCount(3);
  await expect(coming(page)).toContainText("There may be more today.");
  const fewer = coming(page).getByRole("button", { name: "Show fewer" });
  await expect(fewer).toBeFocused();

  // No news come, as while the connection is lost.
  await page.clock.setFixedTime(new Date(ITEMS[0].at));
  await page.clock.runFor(10 * 60_000);
  await expect(lines(page)).toHaveCount(2);
  await expect(lines(page).first()).toContainText("20:00");

  // The button stays while it has the focus, and goes without any line.
  await changeDisplay(page, "hallway", { coming: undefined });
  await expect(lines(page)).toHaveCount(0);
  await expect(fewer).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(coming(page)).toBeHidden();
  await changeDisplay(page, "hallway", {
    pause: { until: null },
    coming: { items: [], validUntil },
  });
  await expect(coming(page)).toContainText("Nothing until you resume.");
  await expect(coming(page).getByRole("button")).toHaveCount(0);
});

test("yesterday's empty forecast says nothing about today", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  await openDisplays(page);
  await page.clock.setFixedTime(new Date("2026-12-24T23:55:00Z"));
  await changeDisplay(page, "hallway", {
    ...WITH_RULE,
    coming: { items: [], validUntil },
  });
  await expect(coming(page)).toContainText("Nothing more today.");

  // No news come, as while the connection is lost.
  await page.clock.setFixedTime(new Date(validUntil));
  await page.clock.runFor(5 * 60_000);
  await expect(coming(page)).toBeHidden();
});

test("the overview names the next change until it is over", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  await openDisplays(page, { devices: ["hallway", "kitchen"] });
  await changeDisplay(page, "hallway", WITH_RULE);
  const hall = row(page, "Hallway display");
  await expect(hall).toContainText("Next: 18:30 Weather");
  await expect(row(page, "Kitchen e-paper")).not.toContainText("Next");

  await page.clock.setFixedTime(new Date(ITEMS[0].at));
  await page.clock.runFor(10 * 60_000);
  await expect(hall).toContainText("Next: 20:00 back to My day");
});

test("what comes fits a phone in German", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDisplays(page, {
    devices: ["hallway", "kitchen"],
    language: "de",
    settings: "Einstellungen öffnen",
  });
  const inTurnUntil = "2026-12-25T00:00:00+00:00";
  const ruleName = "Upstairs_landing_beside_the_big_window_and_the_stairs";
  const items = [
    at("19:00", "weather", "turn"),
    at("20:00", "day", "next", { ruleName }),
    at("21:00", "weather", "turn", { inTurnUntil }),
  ];
  const name = "The weather beside the big window and the stairs";
  await changeDisplay(page, "hallway", {
    ...WITH_RULE,
    schedule: { ...KEPT, dashboardId: "weather" },
    dashboard: { id: "weather", name, state: "ready" },
    coming: { items, validUntil },
  });
  const next = page.locator("ods-display-overview .next");
  await expect(next).toHaveText(`Als Nächstes: gegen 19:00 ${name}`);
  const height = (await next.boundingBox())?.height ?? 0;
  const lineHeight = await next.evaluate((one) =>
    parseFloat(getComputedStyle(one).lineHeight)
  );
  expect(height).toBeCloseTo(lineHeight, 0);
  await expect(row(page, "Hallway display")).toHaveAccessibleName(
    new RegExp(name)
  );
  await row(page, "Hallway display").click();
  await expect(lines(page).first()).toHaveText(/gegen 19:00\s+The weather/);
  await expect(lines(page).last()).toContainText("für den Rest des Tages");

  const body = page.locator("ods-settings .settings");
  expect(
    await body.evaluate((part) => part.scrollWidth - part.clientWidth)
  ).toBe(0);
});
