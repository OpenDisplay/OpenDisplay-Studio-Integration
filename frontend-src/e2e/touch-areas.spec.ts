import { expect, test, type Page } from "@playwright/test";
import type { TouchArea } from "../src/types";
import { undo } from "./basic-helpers";
import {
  changeDisplay,
  lastCall,
  onCommand,
  openDashboard,
  openWithDashboards,
  SCHEDULE,
  storedDashboard,
} from "./helpers";
import { anySheet, boxOf, PHONE, tab } from "./narrow-helpers";

/** Marking what can be tapped on the display, and where the canvas shows it. */

const COMPOSE = "opendisplay_studio/compose_preview";
/** Not where the element is: only the backend knows where its area is. */
const AREA: TouchArea = {
  itemId: "lamp",
  name: "Lamp",
  box: { x: 200, y: 120, width: 40, height: 24 },
  reach: { x: 180, y: 92, width: 80, height: 80 },
};
const LAMP = {
  id: "lamp",
  name: "Lamp",
  kind: "primitive",
  locked: false,
  hidden: false,
  primitive: {
    type: "rectangle",
    x_start: 400,
    y_start: 200,
    x_end: 500,
    y_end: 260,
    fill: "black",
  },
};
const PLAIN = {
  ...LAMP,
  id: "plain",
  name: "Plain",
  primitive: { ...LAMP.primitive, y_start: 300, y_end: 360 },
};

const area = (page: Page) => page.locator("ods-canvas .touch-area");
const section = (page: Page) =>
  page.locator("ods-inspector .inspector-section").filter({
    has: page.locator("summary", { hasText: /^Touch$/ }),
  });
const nameField = (page: Page) =>
  section(page).getByRole("textbox", { name: "Name" });
const row = (page: Page, name: string) =>
  page.getByRole("treeitem", { name: new RegExp(name) });

const open = async (
  page: Page,
  items: object[],
  { address = "/", devices = ["hallway"] } = {}
) => {
  await openWithDashboards(page, [storedDashboard("hall", "Hall", { items })], {
    address,
    devices,
  });
  // The mock draws nothing, so it does not know the areas either.
  await page.waitForFunction(() => window.__ODS_E2E__.hassRevision() >= 2);
  await page.evaluate(
    ([command, touchArea]) => {
      const panel = document.querySelector("ods-app") as HTMLElement & {
        hass: {
          callWS: (message: { type: string }) => Promise<object>;
        };
      };
      const { hass } = panel;
      panel.hass = {
        ...hass,
        callWS: async (message) => {
          const answer = await hass.callWS(message);
          const isMarked = JSON.stringify(message).includes('"touch":');
          return message.type === command && isMarked
            ? { ...answer, touchAreas: [touchArea] }
            : answer;
        },
      };
    },
    [COMPOSE, AREA] as const
  );
};

const composedTouch = async (page: Page) => {
  const call = (await lastCall(page, COMPOSE)) as {
    dashboard: { items: Array<{ touch?: { name: string } }> };
  };
  return call.dashboard.items[0].touch;
};

test("an element becomes a touch area with its own name, and undo takes each step back", async ({
  page,
}) => {
  await open(page, [LAMP]);
  await openDashboard(page, "Hall");
  await row(page, "Lamp").click();
  const mark = section(page).getByRole("switch", { name: "Touch area" });
  await expect(mark).not.toBeChecked();
  await mark.click();
  await expect(nameField(page)).toHaveValue("Lamp");
  await expect.poll(() => composedTouch(page)).toEqual({ name: "Lamp" });

  await nameField(page).fill("  Light  ");
  await nameField(page).press("Enter");
  await expect(nameField(page)).toHaveValue("Light");
  await expect.poll(() => composedTouch(page)).toEqual({ name: "Light" });

  // Neither of these is a step to undo, and the name that counts is shown again.
  await nameField(page).fill("Unknown");
  await nameField(page).press("Enter");
  await expect(nameField(page)).toHaveValue("Light");
  await expect(page.locator("ha-alert.hint")).toContainText(
    "“Unknown” has another meaning in Home Assistant."
  );
  await nameField(page).fill("   ");
  await nameField(page).press("Enter");
  await expect(nameField(page)).toHaveValue("Light");

  await undo(page).click();
  await expect(nameField(page)).toHaveValue("Lamp");
  await undo(page).click();
  await expect(mark).not.toBeChecked();
  await expect(nameField(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
});

test("the canvas shows the areas of the preview while they matter, or as long as wanted", async ({
  page,
}) => {
  await open(page, [{ ...LAMP, touch: { name: "Lamp" } }, PLAIN]);
  await openDashboard(page, "Hall");
  await expect(page.locator("ods-canvas .canvas > img")).toBeVisible();
  await expect(area(page)).toHaveCount(0);

  await row(page, "Lamp").click();
  await expect(area(page)).toHaveCount(1);
  const canvas = await boxOf(page.locator("ods-canvas .canvas"));
  const shown = await boxOf(area(page));
  const scale = canvas.width / 800;
  expect(shown.x - canvas.x).toBeCloseTo(AREA.box.x * scale, 0);
  expect(shown.y - canvas.y).toBeCloseTo(AREA.box.y * scale, 0);
  expect(shown.width).toBeCloseTo(AREA.box.width * scale, 0);

  await row(page, "Plain").click();
  await expect(area(page)).toHaveCount(0);
  await section(page).hover();
  await expect(area(page)).toHaveCount(1);
  await row(page, "Plain").hover();
  await expect(area(page)).toHaveCount(0);

  const show = page.getByRole("button", { name: "Show touch areas" });
  await show.click();
  await expect(show).toHaveAttribute("aria-pressed", "true");
  await expect(area(page)).toHaveCount(1);
  // The old picture stays when the next one fails, but where the areas are now is unknown.
  await onCommand(page, COMPOSE, "refuse");
  await page
    .getByRole("spinbutton", { name: "X", exact: true })
    .first()
    .fill("300");
  await page.keyboard.press("Enter");
  await expect(area(page)).toHaveCount(0);
});

const makeRule = (page: Page) =>
  section(page).getByRole("button", { name: "Make a rule for it" });
const settings = (page: Page) => page.locator("ods-settings-displays");
const showLamp = async (page: Page) => {
  await openDashboard(page, "Hall");
  await row(page, "Lamp").click();
};

test("a saved touch area leads to a new rule for the display that can show it", async ({
  page,
}) => {
  const touchEntityId = "event.hallway_display_touch";
  const marked = { ...LAMP, touch: { name: "Lamp" } };
  await open(page, [marked], { devices: ["hallway", "kitchen"] });
  await showLamp(page);
  await nameField(page).fill("Light");
  await nameField(page).press("Enter");
  await expect(makeRule(page)).toBeDisabled();
  await expect(section(page)).toContainText("Save the dashboard first.");
  await undo(page).click();

  await makeRule(page).click();
  await expect(settings(page).getByRole("alert")).toContainText(
    "No matching display has Touch enabled."
  );
  await page.getByRole("button", { name: "Back to dashboards" }).click();
  const schedule = { ...SCHEDULE, dashboardId: "hall", automatic: true };
  await changeDisplay(page, "hallway", { touchEntityId, schedule });
  // The other one has another size.
  await changeDisplay(page, "kitchen", { touchEntityId: "event.kitchen" });
  await showLamp(page);
  await makeRule(page).click();
  const rule = page.locator("ods-rule-page");
  await expect(rule).toContainText("Hallway display");
  await expect(rule.getByLabel("Target")).toHaveValue(/hallway_display_touch/);
  await rule.getByRole("button", { name: "Edit in YAML" }).click();
  await expect(rule.getByLabel("YAML")).toHaveValue(
    /"options":\s*{\s*"event_type":\s*\[\s*"Lamp"\s*\]\s*}/
  );

  await rule.getByRole("button", { name: "Hallway display" }).click();
  await page.getByRole("button", { name: "Back to dashboards" }).click();
  await changeDisplay(page, "kitchen", { width: 800, height: 480 });
  await showLamp(page);
  await makeRule(page).click();
  await expect(settings(page).getByRole("alert")).toHaveText(
    "For which display?"
  );
  await settings(page).getByRole("button", { name: "Kitchen" }).click();
  await expect(settings(page)).toContainText("has no usual dashboard yet");
  await expect(rule).toHaveCount(0);
  expect(await lastCall(page, "opendisplay_studio/set_display_rule")).toBe(
    undefined
  );
});

test("the section fits a phone in German", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, [{ ...LAMP, touch: { name: "Lamp" } }], {
    address: "/?lang=de",
  });
  await page.getByRole("button", { name: /Hall/ }).first().click();
  await tab(page, "Elemente").click();
  await row(page, "Lamp").click();
  await tab(page, "Eigenschaften").click();
  await expect(anySheet(page)).toBeVisible();
  const mark = section(page).getByRole("switch", { name: "Touch-Fläche" });
  await mark.scrollIntoViewIfNeeded();
  await expect(mark).toBeChecked();

  const { sideways, right } = await section(page).evaluate((part) => ({
    sideways: part.scrollWidth - part.clientWidth,
    right: part.getBoundingClientRect().right,
  }));
  expect(sideways).toBe(0);
  expect(right).toBeLessThanOrEqual(PHONE.width);
});
