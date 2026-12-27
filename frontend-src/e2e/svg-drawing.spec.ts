import { expect, test, type Page } from "@playwright/test";
import {
  expectFocusStaysIn,
  libraryItem,
  openDashboard,
  openWithDashboards,
  type storedDashboard,
} from "./helpers";
import {
  board,
  button,
  childrenOf,
  container,
  expectNothingChanged,
  inklet,
  items,
  outline,
  pointAt,
} from "./layout-helpers";
import { boxOf, middleOf, PHONE, tab } from "./narrow-helpers";
import { strings } from "../src/strings";
import type { StudioItem } from "../src/types";

/** An SVG drawing is pasted, checked and shown before it becomes an Image. */

const SVG = '<svg viewBox="0 0 3 2"><path d="M0 0h3v2z"/></svg>';
const ADDRESS = `data:image/svg+xml;base64,${btoa(SVG)}`;
const FRAME = { type: "dlimg", url: ADDRESS, resize_method: "contain" };

const open = async (page: Page, content: StudioItem[] = [], address = "/") => {
  await openWithDashboards(
    page,
    [board("Logos", content)] as unknown as Array<
      ReturnType<typeof storedDashboard>
    >,
    { address }
  );
};

const dialog = (page: Page) => page.locator("ods-svg-dialog dialog");
const field = (page: Page) => dialog(page).getByRole("textbox");
const picture = (page: Page) => dialog(page).locator("img");
const add = (page: Page) => button(page, "Add to dashboard");

const paste = async (page: Page, text = SVG) => {
  await field(page).fill(text);
  await button(page, "Check").click();
};

test("a pasted drawing is checked, added and undone, by click and by drop", async ({
  page,
}) => {
  const wide = ["One", "Two", "Three"].map((name) =>
    inklet(name, name, { w: 110 })
  );
  const rules = {
    display: "flex",
    direction: "row",
    wrap: true,
    gap: 0,
  } as const;
  await open(page, [
    container("row", "Row", 100, rules, wide, { height: 180 }),
  ]);
  await openDashboard(page, "Logos");
  await libraryItem(page, "SVG drawing").click();
  await expect(field(page)).toBeFocused();
  await expect(add(page)).toBeDisabled();
  await expectFocusStaysIn(page, "ods-svg-dialog");
  await page.evaluate(() => window.__ODS_E2E__.photos.holdPreviews());
  await paste(page, "<svg>older</svg>");
  await expect(button(page, "Checking…")).toBeVisible();
  // The answer to an older text does not count.
  await field(page).fill(SVG);
  await page.evaluate(() => window.__ODS_E2E__.photos.releasePreviews());
  await expect(button(page, "Check")).toBeVisible();
  await expect(picture(page)).toHaveCount(0);
  await expect(add(page)).toBeDisabled();
  await button(page, "Check").click();
  await expect(picture(page)).toBeVisible();
  await expect(picture(page)).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/
  );
  await add(page).click();
  await expect(dialog(page)).toHaveCount(0);
  const [, added] = await items(page);
  expect(added).toMatchObject({
    primitive: { ...FRAME, xsize: 160, ysize: 107 },
  });
  await expect(outline(page, added.id)).toHaveClass(/selected/);

  // One step takes it back.
  await button(page, "Undo").click();
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(outline(page, added.id)).toHaveCount(0);

  const entry = middleOf(await boxOf(libraryItem(page, "SVG drawing")));
  await page.mouse.move(entry.x, entry.y);
  await page.mouse.down();
  await pointAt(page, 280, 130);
  await page.mouse.up();
  await page.evaluate(() => {
    window.__ODS_E2E__.photos.previewSize = { width: 10, height: 100 };
  });
  await paste(page);
  await add(page).click();
  // It goes where the marker was, although so narrow a drawing fits after the second one.
  const [first, dropped, ...others] = await childrenOf(page, "row");
  expect(first.name).toBe("One");
  expect(dropped).toMatchObject({ primitive: { ...FRAME, xsize: 12 } });
  expect(others.map(({ name }) => name)).toEqual(["Two", "Three"]);
  await button(page, "Undo").click();
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a refused drawing says why and adds nothing", async ({ page }) => {
  await open(page);
  await openDashboard(page, "Logos");
  await libraryItem(page, "SVG drawing").click();
  await page.evaluate(() => {
    window.__ODS_E2E__.photos.drawingRefusal = "drawing_too_slow";
  });

  await paste(page);

  const { too_slow, no_text } = strings.svgDrawing.reasons;
  await expect(dialog(page)).toContainText(too_slow);
  await expect(add(page)).toBeDisabled();
  await dialog(page)
    .locator("input[type=file]")
    .setInputFiles({
      name: "logo.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from([0xff]),
    });
  await expect(dialog(page)).toContainText(no_text);
  await expect(dialog(page)).not.toContainText(too_slow);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expectNothingChanged(page);
});

test("what was left out of a file is named before it is added", async ({
  page,
}) => {
  await open(page);
  await openDashboard(page, "Logos");
  await page.evaluate(() => {
    window.__ODS_E2E__.photos.ignored = ["text", "links"];
  });
  await libraryItem(page, "SVG drawing").click();
  await dialog(page)
    .locator("input[type=file]")
    .setInputFiles({
      name: "logo.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(SVG),
    });
  await expect(field(page)).toHaveValue(SVG);

  await button(page, "Check").click();

  const { text, links } = strings.svgDrawing.ignored;
  await expect(dialog(page)).toContainText(text);
  await expect(dialog(page)).toContainText(links);
  await expect(add(page)).toBeEnabled();
});

test("the dialog fits a phone in German", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, [], "/?lang=de");
  await page.locator(".dashboard-card").first().click();
  await page.evaluate(() => {
    const { photos } = window.__ODS_E2E__;
    photos.ignored = ["text", "pictures", "animation", "scripts", "rules"];
    photos.previewSize = { width: 400, height: 600 };
  });
  await tab(page, "Hinzufügen").click();
  await libraryItem(page, "SVG-Zeichnung").click();
  await field(page).fill(SVG);
  await button(page, "Prüfen").click();
  await expect(picture(page)).toBeVisible();

  const names = ["Datei wählen", "Abbrechen", "Zum Dashboard hinzufügen"];
  for (const name of names) {
    const { x, y, width, height } = await boxOf(button(page, name));
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(PHONE.width);
    expect(y + height).toBeLessThanOrEqual(PHONE.height);
  }
  const body = dialog(page).locator(".body");
  expect(await body.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(
    0
  );
  await button(page, "Zum Dashboard hinzufügen").click();
  await expect(dialog(page)).toHaveCount(0);
});
