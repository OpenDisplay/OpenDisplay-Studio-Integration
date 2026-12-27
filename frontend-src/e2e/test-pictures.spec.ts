import { expect, test, type Page } from "@playwright/test";
import { details, openDisplays } from "./displays-helpers";
import {
  callCount,
  changeDisplay,
  finishCommands,
  lastCall,
  onCommand,
} from "./helpers";

/** The test pictures of a display, in "More" below the pixels that the frame hides. */

const PICTURE = "opendisplay_studio/calibration_picture";
const MARGINS = { top: 40, right: 0, bottom: 0, left: 80 };
const NO_MARGINS = { top: 0, right: 0, bottom: 0, left: 0 };

const panel = (page: Page) => page.locator("ods-test-pictures");
const button = (page: Page, name: string | RegExp) =>
  panel(page).getByRole("button", { name });
const choice = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true });
const picture = (page: Page) => panel(page).getByRole("img");

const drawing = (page: Page) => picture(page).locator("image");
const sentPictures = (page: Page) =>
  page.evaluate(
    (type) =>
      window.__ODS_E2E__
        .calls()
        .filter((call) => call.type === type && call.send !== false).length,
    PICTURE
  );

const open = async (page: Page, more = "More", title = "Test pictures") => {
  await details(page).getByText(more, { exact: true }).click();
  await panel(page).getByText(title, { exact: true }).click();
};

test.describe("test pictures", () => {
  test("are looked at first, and the button sends the one that is shown", async ({
    page,
  }) => {
    await openDisplays(page);
    await open(page);
    await expect(picture(page)).toHaveAccessibleName("Test picture: Colors");

    // The answer to the first choice arrives after the one to the next.
    await onCommand(page, PICTURE, "late");
    await choice(page, "Text").click();
    await choice(page, "Edges").click();
    await expect(button(page, "Send to Hallway display")).toBeEnabled();
    await finishCommands(page);
    await expect(button(page, "Send to Hallway display")).toBeEnabled();
    await expect(picture(page)).toHaveAccessibleName("Test picture: Edges");
    await expect(drawing(page)).toHaveAttribute("href", /edges/);
    expect(await sentPictures(page)).toBe(0);

    // Without margins there is nothing to compare.
    const beside = panel(page).getByRole("switch", {
      name: "Beside the frame",
    });
    await expect(beside).toHaveCount(0);
    await changeDisplay(page, "hallway", { margins: MARGINS });
    await beside.check();
    await expect
      .poll(() => lastCall(page, PICTURE))
      .toMatchObject({ picture: "edges", beside_frame: true, send: false });

    await onCommand(page, PICTURE, "wait");
    const before = await callCount(page, PICTURE);
    await button(page, "Send to Hallway display").dblclick();
    await expect(button(page, "Sending…")).toBeVisible();
    await expect(choice(page, "Colors")).toBeDisabled();
    await expect(beside).toBeDisabled();
    await finishCommands(page);
    const sent = panel(page).getByText("Sent. A display that is asleep");
    await expect(sent).toBeVisible();
    expect(await callCount(page, PICTURE)).toBe(before + 1);
    expect(await lastCall(page, PICTURE)).toEqual({
      type: PICTURE,
      device_id: "hallway",
      picture: "edges",
      beside_frame: true,
      language: "en",
      send: true,
    });

    // Once the margins are gone, it is the whole display again.
    await changeDisplay(page, "hallway", { margins: NO_MARGINS });
    await expect(beside).toHaveCount(0);
    await expect(sent).toHaveCount(0);
    await finishCommands(page);
    await expect(button(page, "Send to Hallway display")).toBeEnabled();
    expect(await lastCall(page, PICTURE)).toMatchObject({
      beside_frame: false,
      send: false,
    });
  });

  test("fit a phone, and need a display that can be reached", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openDisplays(page, {
      language: "de",
      settings: "Einstellungen öffnen",
      tab: "Displays",
    });
    await open(page, "Mehr", "Testbilder");
    await choice(page, "Graustufen").click();
    await expect(picture(page)).toHaveAccessibleName("Testbild: Graustufen");
    const [content, visible] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
    ]);
    expect(content).toBeLessThanOrEqual(visible);

    await changeDisplay(page, "hallway", { isLoaded: false });
    await expect(picture(page)).toHaveCount(0);
    await expect(button(page, /senden/)).toHaveCount(0);
    await expect(
      panel(page).getByText("Home Assistant muss das Display erst erreichen")
    ).toBeVisible();
  });
});
