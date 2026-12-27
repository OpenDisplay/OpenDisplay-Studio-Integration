import { expect, test, type Page } from "@playwright/test";
import { undo } from "./basic-helpers";
import {
  callCount,
  finishCommands,
  onCommand,
  openDashboard,
  openKitchen,
} from "./helpers";

/** The switch that shows the picture before it gets the colors of the display. */

const COMPOSE = "opendisplay_studio/compose_preview";

const toggle = (page: Page) =>
  page.getByRole("button", { name: "Show without color handling" });
const original = (page: Page) => page.locator("ods-canvas img.original-colors");

const addText = async (page: Page) => {
  const before = await page.getByRole("treeitem").count();
  await page
    .locator("ods-library .catalog-item")
    .filter({ hasText: "Text" })
    .first()
    .click();
  await expect(page.getByRole("treeitem")).toHaveCount(before + 1);
};

test("changes only the view, and stays on during edits", async ({ page }) => {
  await openKitchen(page);
  await expect(original(page)).toHaveCount(0);
  const saved = page.getByRole("button", { name: "Save", exact: true });
  await expect(saved).toBeDisabled();

  await toggle(page).click();
  await expect(original(page)).toBeVisible();
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
  await expect(saved).toBeDisabled();
  await expect(
    page.locator(".workspace-meta").getByRole("button", { name: "Undo" })
  ).toBeDisabled();

  const before = await callCount(page, COMPOSE);
  await addText(page);
  await expect.poll(() => callCount(page, COMPOSE)).toBe(before + 2);
  await expect(original(page)).toBeVisible();

  await toggle(page).click();
  await expect(original(page)).toHaveCount(0);
  await undo(page).click();
  // Off, a change asks for one picture as before.
  await expect.poll(() => callCount(page, COMPOSE)).toBe(before + 3);
  await page.waitForTimeout(600);
  expect(await callCount(page, COMPOSE)).toBe(before + 3);
});

test("a late picture does not come back", async ({ page }) => {
  await openKitchen(page);
  const before = await callCount(page, COMPOSE);
  await onCommand(page, COMPOSE, "wait");

  await test.step("after the switch is off", async () => {
    await toggle(page).click();
    await finishCommands(page);
    await expect.poll(() => callCount(page, COMPOSE)).toBe(before + 1);
    // Now the second picture is on its way.
    await toggle(page).click();
    await finishCommands(page);
    await expect.poll(() => callCount(page, COMPOSE)).toBe(before + 2);
    await expect(original(page)).toHaveCount(0);
  });

  await test.step("after a newer one", async () => {
    await toggle(page).click();
    await finishCommands(page);
    await expect.poll(() => callCount(page, COMPOSE)).toBe(before + 3);
    // The change waits longer than this one, so the late picture comes in between.
    await addText(page);
    await page.waitForTimeout(600);
    await finishCommands(page);
    await expect
      .poll(() => callCount(page, COMPOSE))
      .toBeGreaterThan(before + 4);
    await expect(original(page)).toHaveCount(0);
    await finishCommands(page);
    await expect(original(page)).toBeVisible();
  });
});

test("is off in another dashboard, and disabled without a library", async ({
  page,
}) => {
  await openKitchen(page);
  await toggle(page).click();
  await expect(original(page)).toBeVisible();
  await page.getByRole("button", { name: "Dashboards", exact: true }).click();
  await openDashboard(page, "Hallway overview");
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
  await expect(original(page)).toHaveCount(0);

  await page.goto("/?no-color-library");
  await openDashboard(page, "Kitchen display");
  await expect(toggle(page)).toBeDisabled();
  await expect(toggle(page)).toHaveAttribute(
    "title",
    /needs OpenDisplay from HACS/
  );
});
