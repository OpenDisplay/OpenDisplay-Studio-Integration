import { expect, test, type Page } from "@playwright/test";
import type { storedDashboard } from "./helpers";
import {
  callCount,
  lastCall,
  libraryItem,
  openDashboard,
  openWithDashboards,
} from "./helpers";
import {
  board,
  button,
  container,
  items,
  outline,
  row,
} from "./layout-helpers";
import { boxOf, middleOf, PHONE, tab } from "./narrow-helpers";
import { fingersOn, moveFingers } from "./touch-helpers";
import { findItem } from "../src/tree";
import type { DlimgPrimitive, PrimitiveItem, StudioItem } from "../src/types";

/** Choosing which part of a photo stays, and its look. The photo has 1200 × 800 pixels. */

const image = (
  id: string,
  look: Partial<DlimgPrimitive> = {},
  changes: Partial<PrimitiveItem> = {}
): StudioItem => ({
  id,
  name: `Photo ${id}`,
  kind: "primitive",
  locked: false,
  hidden: false,
  primitive: {
    type: "dlimg",
    url: `/local/${id}.png`,
    x: 20,
    y: 20,
    xsize: 100,
    ysize: 80,
    resize_method: "cover",
    rotate: 0,
    ...look,
  },
  ...changes,
});

const open = async (page: Page, content: StudioItem[]) => {
  await openWithDashboards(page, [board("Photos", content)] as unknown as Array<
    ReturnType<typeof storedDashboard>
  >);
  await openDashboard(page, "Photos");
  await expect(page.locator("ods-canvas .canvas img")).toBeVisible();
};

const CHOOSE = "Choose the visible part";
const dialog = (page: Page) => page.locator("ods-photo-part dialog");
/** The photo, on which the part is moved. */
const part = (page: Page) => page.getByRole("slider", { name: "Visible part" });
const photo = (page: Page) => page.locator("ods-photo-part .photo");
const hints = (page: Page) => page.locator("ods-app .hints");
const previews = (page: Page) =>
  callCount(page, "opendisplay_studio/image_preview");

const openDialog = async (page: Page, id: string) => {
  await outline(page, id).click();
  await button(page, CHOOSE).click();
  await expect(part(page)).toBeFocused();
};

const storedOf = async (page: Page, id: string) => {
  const item = findItem(await items(page), id);
  if (item?.kind !== "primitive" || item.primitive.type !== "dlimg") {
    throw new Error(`No image ${id}`);
  }
  const { focus_x, focus_y } = item.primitive;
  return { focus_x, focus_y };
};

/** Where the bright part is in the photo: left, top, width and height in percent. */
const placeOf = async (page: Page) => {
  const inside = await boxOf(page.locator("ods-photo-part .part"));
  const whole = await boxOf(photo(page));
  return [
    (inside.x - whole.x) / whole.width,
    (inside.y - whole.y) / whole.height,
    inside.width / whole.width,
    inside.height / whole.height,
  ].map((share) => Math.round(share * 100));
};

const pressOnPart = async (page: Page) => {
  const start = middleOf(await boxOf(part(page)));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  return start;
};

test("the part of a photo is dragged, and stored only when it is confirmed", async ({
  page,
}) => {
  await open(page, [image("one")]);
  await openDialog(page, "one");
  expect(await placeOf(page)).toEqual([8, 0, 83, 100]);

  await test.step("a drag that ends far beside the dialog reaches the edge", async () => {
    const start = await pressOnPart(page);
    await page.mouse.move(start.x + 30, start.y, { steps: 3 });
    await page.mouse.move(1430, start.y, { steps: 3 });
    await page.mouse.up();
    await expect(part(page)).toHaveAttribute(
      "aria-valuetext",
      "100 % from left to right"
    );
    expect(await placeOf(page)).toEqual([17, 0, 83, 100]);
  });

  await test.step("Escape takes back a drag, and then closes without a change", async () => {
    const start = await pressOnPart(page);
    await page.mouse.move(start.x - 40, start.y, { steps: 3 });
    await expect(part(page)).not.toHaveAttribute("aria-valuenow", "100");
    await page.keyboard.press("Escape");
    await page.mouse.move(start.x - 60, start.y);
    await expect(part(page)).toHaveAttribute("aria-valuenow", "100");
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(button(page, "Undo")).toBeDisabled();
    await expect(button(page, CHOOSE)).toBeFocused();
  });

  await button(page, CHOOSE).click();
  await expect(part(page)).toHaveAttribute("aria-valuenow", "50");
  const start = await pressOnPart(page);
  const { width } = await boxOf(photo(page));
  await page.mouse.move(start.x - width / 24, start.y, { steps: 3 });
  await page.mouse.up();
  await button(page, "Use this part").click();
  await expect(dialog(page)).toHaveCount(0);
  const { focus_x, focus_y } = await storedOf(page, "one");
  expect(focus_x).toBeCloseTo(25, 0);
  expect(focus_y).toBeUndefined();

  await button(page, "Undo").click();
  await expect(button(page, "Undo")).toBeDisabled();
  expect(await storedOf(page, "one")).toEqual({});
});

test("with the keyboard, in a layout, turned and cut in its own size", async ({
  page,
}) => {
  const look = { rotate: 90, focus_y: 20, resize_method: "crop" } as const;
  await open(page, [
    container("row", "Row", 100, { display: "flex", gap: 5 }, [
      image("one", look, { layoutRules: { w: 200, h: 60 } }),
    ]),
  ]);
  await openDialog(page, "one");
  // 200 × 60 of a turned photo of 800 × 1200, and not the stored 100 × 80.
  expect(await placeOf(page)).toEqual([38, 19, 25, 5]);
  // The picture itself is turned as well: a quarter, clockwise.
  const turn = await photo(page)
    .locator("img")
    .evaluate((picture) => {
      const { a, b } = new DOMMatrix(getComputedStyle(picture).transform);
      return [Math.round(a), Math.round(b)];
    });
  expect(turn).toEqual([0, 1]);

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowUp");
  await expect(part(page)).toHaveAttribute(
    "aria-valuetext",
    "51 % from left to right, 10 % from top to bottom"
  );
  await button(page, "Use this part").press("Enter");
  expect(await storedOf(page, "one")).toEqual({ focus_x: 51, focus_y: 10 });

  await button(page, CHOOSE).press("Enter");
  await expect(part(page)).toBeFocused();
  await button(page, "Center").press("Enter");
  await button(page, "Use this part").press("Enter");
  expect(await storedOf(page, "one")).toEqual({});

  await button(page, "Undo").click();
  expect(await storedOf(page, "one")).toEqual({ focus_x: 51, focus_y: 10 });
  await page.getByTitle("Reset Appearance").click();
  expect(await storedOf(page, "one")).toEqual({});
});

test("the button is only there for a photo that is cut, and says why it is off", async ({
  page,
}) => {
  await open(page, [
    image("stretched", { resize_method: "stretch" }),
    image("template", { x: 140 }, { expressions: { url: "{{ 'a' }}" } }),
    image("camera", { x: 260, url: "camera.door" }),
    image(
      "resize",
      { y: 160, resize_method: "stretch" },
      { expressions: { resize_method: "{{ 'cover' }}" } }
    ),
  ]);

  await outline(page, "stretched").click();
  await expect(page.locator("ods-image-field")).toBeVisible();
  await expect(button(page, CHOOSE)).toHaveCount(0);

  await outline(page, "template").click();
  await expect(button(page, CHOOSE)).toBeDisabled();
  await expect(button(page, CHOOSE)).toHaveAccessibleDescription(
    "A template decides about “Image”. Remove it to choose the visible part."
  );

  await outline(page, "resize").click();
  await expect(button(page, CHOOSE)).toBeDisabled();
  await expect(button(page, CHOOSE)).toHaveAccessibleDescription(/“Resize”/);

  await openDialog(page, "camera");
  await expect(dialog(page)).toContainText("that “camera.door” has now");
});

test("a photo that cannot be loaded says why, and can be tried again", async ({
  page,
}) => {
  await open(page, [image("one")]);
  await page.evaluate(() => {
    window.__ODS_E2E__.photos.previewFailure = "the server answered 404";
    window.__ODS_E2E__.photos.holdPreviews();
  });
  await outline(page, "one").click();
  await button(page, CHOOSE).click();
  await expect(dialog(page)).toContainText("Loading the photo…");
  await expect(button(page, "Use this part")).toBeDisabled();

  // The backend is still busy with the first question when the dialog opens again.
  await page.keyboard.press("Escape");
  await button(page, CHOOSE).click();
  await page.evaluate(() => window.__ODS_E2E__.photos.releasePreviews());
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "The photo cannot be loaded: the server answered 404"
  );
  expect(await previews(page)).toBe(1);

  await page.evaluate(() => {
    window.__ODS_E2E__.photos.previewFailure = "";
  });
  await button(page, "Try again").press("Enter");
  await expect(part(page)).toBeFocused();
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);
});

test("the dialog closes when the element gets another photo meanwhile", async ({
  page,
}) => {
  await open(page, [image("one", { focus_x: 10 })]);
  await outline(page, "one").click();
  await page.evaluate(() => window.__ODS_E2E__.photos.hold());
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Upload a photo").click();
  await (
    await chooser
  ).setFiles({
    name: "image.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAIAAACDRijCAAAAHElEQVR4nGM8YaPBQA3ARBVTRg0aNWjUoB" +
        "FsEACk4wFMBkltPgAAAABJRU5ErkJggg==",
      "base64"
    ),
  });
  await expect
    .poll(() => page.evaluate(() => window.__ODS_E2E__.photos.waitingUploads()))
    .toBe(1);
  await openDialog(page, "one");

  await page.evaluate(() => window.__ODS_E2E__.photos.release());

  await expect(dialog(page)).toHaveCount(0);
  await expect(hints(page)).toContainText("was changed meanwhile");
  expect(await storedOf(page, "one")).toEqual({});
});

test("on a phone the dialog fits in German, and a second finger takes back a drag", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openWithDashboards(
    page,
    [
      board("Photos", [image("one", { url: "camera.door" })]),
    ] as unknown as Array<ReturnType<typeof storedDashboard>>,
    { address: "/?lang=de" }
  );
  await page.locator(".dashboard-card").first().click();
  await expect(page.locator("ods-canvas .canvas img")).toBeVisible();
  await outline(page, "one").click();
  await tab(page, "Eigenschaften").click();
  await button(page, "Sichtbaren Teil wählen").click();
  const visible = page.getByRole("slider", { name: "Sichtbarer Teil" });
  await expect(visible).toBeVisible();

  for (const name of ["Zur Mitte", "Abbrechen", "Diesen Teil verwenden"]) {
    const { x, y, width, height } = await boxOf(button(page, name));
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(PHONE.width);
    expect(y + height).toBeLessThanOrEqual(PHONE.height);
  }

  const start = middleOf(await boxOf(visible));
  const touch = await fingersOn(page);
  await touch("touchStart", start);
  await moveFingers(touch, [start], [{ x: start.x - 8, y: start.y }]);
  await expect(visible).not.toHaveAttribute("aria-valuenow", "50");
  await touch("touchStart", start, { x: 20, y: 700 });
  await expect(visible).toHaveAttribute("aria-valuenow", "50");
  await touch("touchEnd");

  await touch("touchStart", start);
  await moveFingers(touch, [start], [{ x: start.x - 90, y: start.y }]);
  await touch("touchEnd");
  await expect(visible).toHaveAttribute(
    "aria-valuetext",
    "0 % von links nach rechts"
  );
});

test("a tiny part at the edge is shown and moved from anywhere on the photo", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const tiny = { xsize: 40, ysize: 40, focus_x: 100, focus_y: 100 };
  await open(page, [image("one", { ...tiny, resize_method: "crop" })]);
  await page.evaluate(() => {
    window.__ODS_E2E__.photos.previewSize = { width: 4000, height: 3000 };
  });
  await outline(page, "one").click();
  await tab(page, "Properties").click();
  await button(page, CHOOSE).click();
  await expect(part(page)).toBeFocused();
  await expect(part(page)).toHaveAccessibleDescription(/Drag anywhere/);
  const whole = await boxOf(photo(page));
  const inside = await boxOf(page.locator("ods-photo-part .part"));
  expect(inside.width).toBeCloseTo(whole.width / 100, 1);
  expect(inside.x + inside.width).toBeCloseTo(whole.x + whole.width, 1);
  /** What is just beside the corner of the photo, where only the outline can be. */
  const corner = () =>
    page.screenshot({
      clip: { x: whole.x + whole.width, y: inside.y, width: 2, height: 2 },
    });
  const atEdge = await corner();

  const start = { x: whole.x + 60, y: whole.y + 60 };
  const touch = await fingersOn(page);
  await touch("touchStart", start);
  await expect(part(page)).toHaveAttribute("aria-valuenow", "100");
  await moveFingers(touch, [start], [{ x: start.x - 30, y: start.y }]);
  await touch("touchEnd");

  await expect(part(page)).toHaveAttribute("aria-valuenow", /^(89|90)/);
  expect((await corner()).equals(atEdge)).toBe(false);
  await page.keyboard.press("ArrowUp");
  const moved = await boxOf(page.locator("ods-photo-part .part"));
  expect(moved.width).toBeCloseTo(inside.width, 1);
});

test("the look of a photo follows a slider, one undo step for a drag", async ({
  page,
}) => {
  const dashboard = board("Photos", [
    image("one", { resize_method: "stretch", brightness: 60 }),
    image("two", { resize_method: "stretch", x: 200 }),
  ]);
  const openOn = async (palette: string) => {
    await openWithDashboards(page, [
      { ...dashboard, display: { ...dashboard.display, palette } },
    ] as unknown as Array<ReturnType<typeof storedDashboard>>);
    await page.locator(".dashboard-card").first().click();
    await outline(page, "one").click();
  };
  const slider = (name: string) => page.getByRole("slider", { name });
  const strength = slider("Color strength");
  const shown = page.locator("ods-slider-field output").last();
  const stored = async () => {
    const item = findItem(await items(page), "one");
    return item?.kind === "primitive" ? item.primitive : undefined;
  };

  await openOn("bwr");
  await expect(slider("Contrast")).toHaveValue("0");

  await strength.scrollIntoViewIfNeeded();
  const start = middleOf(await boxOf(strength));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y, { steps: 3 });
  await expect(shown).toHaveText(/^\+[1-9]/);
  await expect(button(page, "Undo")).toBeDisabled();
  await page.mouse.move(start.x + 400, start.y, { steps: 3 });
  await page.mouse.up();
  await expect(shown).toHaveText("+100");
  expect(await stored()).toMatchObject({ color_strength: 100, brightness: 60 });

  await button(page, "Undo").click();
  await expect(shown).toHaveText("0");
  await expect(button(page, "Undo")).toBeDisabled();

  await test.step("a cancelled drag changes nothing", async () => {
    await strength.scrollIntoViewIfNeeded();
    const dragBy = async (distance: number) => {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + distance, start.y, { steps: 3 });
      await expect(shown).toHaveText(/^\+[1-9]/);
    };
    await dragBy(30);
    await page.keyboard.press("Escape");
    await expect(shown).toHaveText("0");
    await page.mouse.move(start.x + 60, start.y);
    await page.mouse.up();
    await expect(shown).toHaveText("0");

    const touch = await fingersOn(page);
    await touch("touchStart", start);
    await moveFingers(touch, [start], [{ x: start.x + 30, y: start.y }]);
    await expect(shown).toHaveText(/^\+[1-9]/);
    await touch("touchCancel");
    await expect(shown).toHaveText("0");

    // As if a second finger selected another photo meanwhile.
    await dragBy(30);
    await row(page, "two").dispatchEvent("click");
    await expect(shown).toHaveText("0");
    await page.mouse.move(start.x + 60, start.y);
    await page.mouse.up();
    await expect(shown).toHaveText("0");
    await expect(button(page, "Undo")).toBeDisabled();
  });
  await outline(page, "one").click();

  await button(page, "Set Brightness back to 0").click();
  await expect(slider("Brightness")).toHaveValue("0");
  await expect(slider("Brightness")).toBeFocused();
  expect(await stored()).not.toHaveProperty("brightness");

  await openOn("grayscale4");
  await expect(slider("Brightness")).toHaveValue("60");
  await expect(strength).toHaveCount(0);
});

test("a picture is kept in the dashboard, unless its element changes meanwhile", async ({
  page,
}) => {
  await open(page, [image("one", { focus_x: 10 }), image("two", { x: 140 })]);
  const keep = button(page, "Keep in the dashboard");
  const loading = button(page, "Loading the picture…");
  const field = page.locator("ods-image-field .trigger");
  const inspector = page.locator("ods-inspector");
  const release = () =>
    page.evaluate(() => window.__ODS_E2E__.photos.releasePreviews());
  const askSlowly = async () => {
    await page.evaluate(() => window.__ODS_E2E__.photos.holdPreviews());
    await keep.click();
    await expect(loading).toBeVisible();
  };
  await outline(page, "one").click();

  await test.step("the answer is dropped when the dashboard was opened again", async () => {
    await askSlowly();
    await button(page, "Dashboards").click();
    await openDashboard(page, "Photos");
    await outline(page, "one").click();
    await release();
    await expect(hints(page)).toContainText("The picture was not kept");
    await expect(field).toContainText("/local/one.png");
  });

  await test.step("the answer leaves a YAML text alone that is being edited", async () => {
    await askSlowly();
    await button(page, "YAML").click();
    const text = page.getByRole("textbox", { name: "Dashboard YAML" });
    const edited = (await text.inputValue()).replace("Photo one", "Garden");
    await text.fill(edited);
    await release();
    await expect(hints(page)).toContainText("The picture was not kept");
    await button(page, "Apply").click();
    await outline(page, "one").click();
    await expect(field).toContainText("/local/one.png");
    await button(page, "Undo").click();
  });

  await test.step("the answer is dropped when the element has another size", async () => {
    await askSlowly();
    const width = inspector.getByRole("spinbutton", { name: "Width" });
    await width.fill("90");
    await width.press("Enter");
    await release();
    await expect(hints(page)).toContainText("The picture was not kept");
    await expect(keep).toBeEnabled();
    await expect(field).toContainText("/local/one.png");
    await button(page, "Undo").click();
  });

  await test.step("one that does not fit changes nothing", async () => {
    await page.evaluate(() => {
      window.__ODS_E2E__.photos.embeddedLength = 400_001;
    });
    await keep.click();
    await expect(hints(page)).toContainText("400 KB left for pictures");
    await expect(field).toContainText("/local/one.png");
    await page.evaluate(() => {
      window.__ODS_E2E__.photos.embeddedLength = 48_000;
    });
  });

  await test.step("one that takes the room of a checked drawing keeps that out", async () => {
    await page.evaluate(() => {
      window.__ODS_E2E__.photos.embeddedLength = 399_990;
    });
    await askSlowly();
    await libraryItem(page, "SVG drawing").click();
    const drawing = page.locator("ods-svg-dialog dialog");
    await drawing.getByRole("textbox").fill("<svg/>");
    await button(page, "Check").click();
    await release();
    await button(page, "Add to dashboard").click();
    await expect(drawing).toContainText("0 KB left for pictures");
    await expect(button(page, "Add to dashboard")).toBeDisabled();
    await button(page, "Cancel").click();
    await button(page, "Undo").click();
    await expect(field).toContainText("/local/one.png");
    await page.evaluate(() => {
      window.__ODS_E2E__.photos.embeddedLength = 48_000;
    });
  });

  await test.step("it is kept with its part, in one undo step", async () => {
    await askSlowly();
    await release();
    await expect(inspector).toContainText(
      "In the dashboard, 48 KB. 352 KB left."
    );
    // The button is gone, and the shortcuts go on in the editor.
    await expect(page.locator(".shell")).toBeFocused();
    expect(
      await lastCall(page, "opendisplay_studio/embed_image")
    ).toMatchObject({ width: 100, height: 80, left: 400_000 });
    await expect(field).toHaveAttribute("title", "In the dashboard");
    expect(await storedOf(page, "one")).toMatchObject({ focus_x: 10 });
    await button(page, "Undo").click();
    await expect(field).toContainText("/local/one.png");
    await expect(button(page, "Undo")).toBeDisabled();
    await button(page, "Redo").click();
  });

  await test.step("it is copied although the browser has no room for it", async () => {
    await outline(page, "two").click();
    await page.keyboard.press("Control+c");
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    await outline(page, "one").click();
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Control+v");
    await expect(inspector).toContainText(
      "In the dashboard, 48 KB. 304 KB left."
    );
  });

  await test.step("the older copy does not come back after a reload", async () => {
    await page.reload();
    await openDashboard(page, "Photos");
    await outline(page, "one").click();
    await page.keyboard.press("Control+v");
    expect(await items(page)).toHaveLength(2);
  });
});
