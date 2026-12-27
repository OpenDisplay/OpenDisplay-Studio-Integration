import { expect, test, type Page } from "@playwright/test";
import { undo } from "./basic-helpers";
import {
  finishCommands,
  lastCall,
  onCommand,
  openDashboard,
  openKitchen,
} from "./helpers";

/** The switch that shows the picture before it gets the colors of the display. */

const COMPOSE = "opendisplay_studio/compose_preview";

const toggle = (page: Page) =>
  page.getByRole("button", { name: "Show without color handling" });
const original = (page: Page) => page.locator("ods-canvas img.original-colors");
const sent = (page: Page) =>
  page.locator("ods-canvas .canvas > img:not(.original-colors)");
const address = async (page: Page) =>
  String(await sent(page).getAttribute("src"));

/** Waits until the picture in full color is loaded, and is of what `sent` shows. */
const showsOriginal = async (page: Page) => {
  await expect(sent(page)).toBeHidden();
  const inBlack = await address(page);
  const inFullColor = inBlack.replaceAll("black", "%23b34700");
  expect(inFullColor).not.toBe(inBlack);
  await expect(original(page)).toHaveAttribute("src", inFullColor);
};
const showsSent = async (page: Page) => {
  await expect(original(page)).toHaveCount(0);
  await expect(sent(page)).toBeVisible();
};
/** Changes what the picture shows. */
const deleteKitchen = async (page: Page) => {
  await page.getByRole("treeitem", { name: /Kitchen/ }).click();
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "Delete element" }).click();
};

test("changes only the view, and stays on during edits", async ({ page }) => {
  await openKitchen(page);
  await showsSent(page);
  const before = await address(page);

  await toggle(page).click();
  await showsOriginal(page);
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Save", exact: true })
  ).toBeDisabled();
  await expect(undo(page)).toBeDisabled();

  await deleteKitchen(page);
  await expect(sent(page)).not.toHaveAttribute("src", before);
  await showsOriginal(page);

  await toggle(page).click();
  await showsSent(page);
  await undo(page).click();
  await expect(sent(page)).toHaveAttribute("src", before);
  await showsSent(page);
  expect(await lastCall(page, COMPOSE)).not.toHaveProperty("original_colors");
});

test("a late picture does not come back", async ({ page }) => {
  await openKitchen(page);

  await test.step("after a newer one", async () => {
    const before = await address(page);
    await onCommand(page, COMPOSE, "late");
    await toggle(page).click();
    await deleteKitchen(page);
    await expect(sent(page)).not.toHaveAttribute("src", before);
    await finishCommands(page);
    await expect(sent(page)).not.toHaveAttribute("src", before);
    await showsOriginal(page);
  });

  await test.step("after the switch is off", async () => {
    const before = await address(page);
    await onCommand(page, COMPOSE, "late");
    await undo(page).click();
    await expect
      .poll(async () => JSON.stringify(await lastCall(page, COMPOSE)))
      .toContain('"Kitchen"');
    await toggle(page).click();
    await finishCommands(page);
    await expect(sent(page)).not.toHaveAttribute("src", before);
    await showsSent(page);
  });
});

test("goes off if only the second picture cannot be loaded", async ({
  page,
}) => {
  await openKitchen(page);
  await page.evaluate(() => {
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: { callWS: (message: object) => Promise<object> };
    };
    const { hass } = panel;
    const callWS = async (message: object) => {
      const answer = await hass.callWS(message);
      return "original_colors" in message
        ? { ...answer, originalUrl: "data:image/png;base64,AAAA" }
        : answer;
    };
    panel.hass = { ...hass, callWS };
  });

  await toggle(page).click();

  await expect
    .poll(() => lastCall(page, COMPOSE))
    .toHaveProperty("original_colors");
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
  await showsSent(page);
});

test("is off in another dashboard, and disabled without a library", async ({
  page,
}) => {
  await openKitchen(page);
  await toggle(page).click();
  await showsOriginal(page);
  await page.getByRole("button", { name: "Dashboards", exact: true }).click();
  await openDashboard(page, "Hallway overview");
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
  await showsSent(page);

  await page.goto("/?no-color-library");
  await openDashboard(page, "Kitchen display");
  await expect(toggle(page)).toBeDisabled();
  await expect(toggle(page)).toHaveAttribute(
    "title",
    /needs OpenDisplay from HACS/
  );
});
