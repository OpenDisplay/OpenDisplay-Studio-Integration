import { expect, test, type Locator, type Page } from "@playwright/test";
import { openGrid } from "./basic-helpers";
import {
  exportAs,
  importFile,
  libraryItem,
  openDashboard,
  openGallery,
  openWithDashboards,
} from "./helpers";
import {
  board,
  button,
  container,
  inklet,
  items,
  namesOf,
  outline,
  row,
  text,
} from "./layout-helpers";
import { boxOf, middleOf, PHONE, tab } from "./narrow-helpers";
import { findItem } from "../src/tree";
import type { Dashboard, PrimitiveItem, StudioItem } from "../src/types";

/** Uploading a photo, by the button of the field and by letting go of a file. */

/** A picture that every browser and the backend can read, of 24 × 16 pixels. */
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAIAAACDRijCAAAAHElEQVR4nGM8YaPBQA3ARBVTRg0aNWjUoB" +
    "FsEACk4wFMBkltPgAAAABJRU5ErkJggg==",
  "base64"
).toString("latin1");
const FOLDER = "/media/local/opendisplay_studio/";
const UPLOADED = /^\/media\/local\/opendisplay_studio\/image-\w{8}\.png$/;

const image = (
  id: string,
  x: number,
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
    x,
    y: 20,
    xsize: 100,
    ysize: 80,
    resize_method: "stretch",
    rotate: 0,
  },
  ...changes,
});

type Stored = Parameters<typeof openWithDashboards>[1];

const open = async (page: Page, content: StudioItem[], other?: Dashboard) => {
  await openWithDashboards(page, [
    board("Photos", content),
    ...(other ? [other] : []),
  ] as unknown as Stored);
  await openDashboard(page, "Photos");
  await expect(page.locator("ods-canvas .canvas img")).toBeVisible();
};

const hold = (page: Page) =>
  page.evaluate(() => window.__ODS_E2E__.photos.hold());
const saved = (page: Page) =>
  page.evaluate(() => window.__ODS_E2E__.photos.saved());

/** Until the upload has come to Home Assistant, which answers only when it is released. */
const uploadWaits = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__ODS_E2E__.photos.waitingUploads()))
    .toBe(1);
const release = (page: Page) =>
  page.evaluate(() => window.__ODS_E2E__.photos.release());

interface DroppedFile {
  name: string;
  text: string;
}

/**
 * Drags files to where the pointer is and lets them go, as the browser does: it gives them only
 * to what has taken them while they were over it. Returns whether that was so. `isForced` lets
 * them go all the same, and then says whether the browser would open them.
 */
const dropFiles = (
  page: Page,
  { x, y }: { x: number; y: number },
  files: DroppedFile[] = [{ name: "image.png", text: PHOTO }],
  { letsGo = true, isForced = false } = {}
) =>
  page.evaluate(
    ([clientX, clientY, list, isLetGo, isAlways]) => {
      let target = document.elementFromPoint(clientX, clientY);
      while (target?.shadowRoot?.elementFromPoint(clientX, clientY)) {
        const inner = target.shadowRoot.elementFromPoint(clientX, clientY);
        if (inner === target) break;
        target = inner;
      }
      const dataTransfer = new DataTransfer();
      // The one of a script ignores what the page sets, unlike that of a real drag.
      Object.defineProperty(dataTransfer, "dropEffect", {
        value: "copy",
        writable: true,
      });
      for (const { name, text } of list) {
        const bytes = Uint8Array.from(text, (sign) => sign.charCodeAt(0));
        dataTransfer.items.add(new File([bytes], name));
      }
      const send = (type: string): DragEvent => {
        const event = new DragEvent(type, {
          dataTransfer,
          clientX,
          clientY,
          bubbles: true,
          composed: true,
          cancelable: true,
        });
        target?.dispatchEvent(event);
        return event;
      };
      const over = send("dragover");
      const isTaken =
        over.defaultPrevented && over.dataTransfer?.dropEffect !== "none";
      const isDropped = isAlways || (isTaken && isLetGo);
      const opensInBrowser = isDropped && !send("drop").defaultPrevented;
      return { isTaken, opensInBrowser };
    },
    [x, y, files, letsGo, isForced] as const
  );

const centerOf = async (page: Page, selector: string) => {
  const part = page.locator(selector);
  await part.scrollIntoViewIfNeeded();
  return middleOf(await boxOf(part));
};

/** Where a point of the display is in the window. */
const displayPoint = async (page: Page, x: number, y: number) => {
  const canvas = await boxOf(page.locator("ods-canvas .canvas"));
  return {
    x: canvas.x + (x / 400) * canvas.width,
    y: canvas.y + (y / 300) * canvas.height,
  };
};

const pictureOf = async (page: Page, id: string): Promise<string> => {
  const item = findItem(await items(page), id);
  if (item?.kind !== "primitive" || item.primitive.type !== "dlimg") {
    throw new Error(`No image ${id}`);
  }
  return item.primitive.url;
};

const choosePhoto = async (
  page: Page,
  { name, text: content }: DroppedFile = { name: "image.png", text: PHOTO },
  label = "Upload a photo"
) => {
  const chooser = page.waitForEvent("filechooser");
  await button(page, label).click();
  await (
    await chooser
  ).setFiles({
    name,
    mimeType: "image/png",
    buffer: Buffer.from(content, "latin1"),
  });
};

const expectOnPhone = async (part: Locator) => {
  const { x, width } = await boxOf(part);
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x + width).toBeLessThanOrEqual(PHONE.width);
};

const pictureButton = (page: Page) =>
  page.locator("ods-image-field").getByRole("button", { name: "Image" });
const progress = (page: Page) => page.getByRole("progressbar");
const hints = (page: Page) => page.locator("ods-app .hints");
const news = (page: Page) => page.locator("ods-photo-progress ha-alert");

test("the button uploads a photo, and one undo brings the old picture back", async ({
  page,
}) => {
  await open(page, [image("one", 20)]);
  await outline(page, "one").click();
  const field = pictureButton(page);
  await hold(page);

  await choosePhoto(page);

  await uploadWaits(page);
  await expect(progress(page)).toBeVisible();
  await expect(hints(page).getByRole("status")).toContainText(
    "Uploading “image.png”…"
  );
  await expect(field).toContainText("/local/one.png");
  await release(page);
  await expect(field).toContainText(FOLDER);
  await expect(progress(page)).toHaveCount(0);
  await expect(news(page)).toContainText("My media / opendisplay_studio");

  // Phones call every photo the same, and Home Assistant would replace the first one.
  const first = await field.getAttribute("title");
  await choosePhoto(page);
  await expect.poll(() => saved(page).then((all) => all.length)).toBe(2);
  await expect(field).not.toHaveAttribute("title", first ?? "");
  await button(page, "Undo").click();
  await expect(field).toHaveAttribute("title", first ?? "");
  await button(page, "Undo").click();
  await expect(field).toContainText("/local/one.png");
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a file goes where it is let go", async ({ page }) => {
  await open(page, [
    image("one", 20),
    image("two", 160),
    container("row", "Row", 200, { display: "flex", gap: 5 }, [
      inklet("first", "First", { w: 60, h: 20 }),
      inklet("last", "Last", { w: 60, h: 20 }),
      image("inside", 0, { layoutRules: { w: 60, h: 50 } }),
    ]),
  ]);

  await test.step("on the field of the selected element", async () => {
    await outline(page, "one").click();
    await dropFiles(page, await centerOf(page, "ods-image-field .trigger"));
    await expect(pictureButton(page)).toContainText(FOLDER);
  });

  await test.step("on another element, which need not be selected", async () => {
    await dropFiles(page, await centerOf(page, "[data-item-id=two].selection"));
    await expect.poll(() => pictureOf(page, "two")).toMatch(UPLOADED);
    await expect(outline(page, "one")).toHaveClass(/selected/);
  });

  await test.step("on a handle of an element in a layout", async () => {
    await outline(page, "inside").click();
    const handle = ".layout-handles .resize-handle >> nth=0";
    await dropFiles(page, await centerOf(page, handle));
    await expect.poll(() => pictureOf(page, "inside")).toMatch(UPLOADED);
    await outline(page, "one").click();
  });

  await test.step("on the empty canvas, as a new element in one step", async () => {
    await dropFiles(page, await displayPoint(page, 200, 150), [
      { name: "image.png", text: PHOTO },
      { name: "other.png", text: PHOTO },
    ]);
    await expect(news(page)).toContainText("only the first one");
    const added = (await items(page)).at(-1);
    expect(added).toMatchObject({
      primitive: {
        type: "dlimg",
        url: expect.stringMatching(UPLOADED),
        x: 120,
        y: 90,
        // In a frame of any shape, a photo keeps its proportions.
        resize_method: "cover",
      },
    });
    await expect(outline(page, added?.id ?? "")).toHaveClass(/selected/);
    await button(page, "Undo").click();
    await expect.poll(() => items(page).then((all) => all.length)).toBe(3);
  });

  await test.step("in the order of a layout", async () => {
    const between = await displayPoint(page, 105, 230);
    await dropFiles(page, between, undefined, { letsGo: false });
    await expect(page.locator(".insertion-marker")).toBeVisible();
    await dropFiles(page, between);
    await expect
      .poll(() => namesOf(page, "row"))
      .toEqual([
        "First",
        expect.stringMatching(/^dlimg_/),
        "Last",
        "Photo inside",
      ]);
    await expect(page.locator(".insertion-marker")).toHaveCount(0);
  });
});

test("a file beside the places for it is not opened by the browser", async ({
  page,
}) => {
  await open(page, [image("one", 20)]);
  // So large that the display is under everything that lies over the canvas.
  await page.locator("ods-canvas .canvas-stage").hover();
  await page.keyboard.down("Control");
  for (let step = 0; step < 4; step += 1) await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");

  for (const place of [
    "ods-header header",
    "ods-library .catalog-item >> nth=0",
    ".layer-row",
    // It lies over the display.
    "ods-zoom-bar .zoom-controls",
  ]) {
    const { x, y } = await boxOf(page.locator(place));
    const at = { x: x + 60, y: y + 15 };
    expect(await dropFiles(page, at, undefined, { isForced: true })).toEqual({
      isTaken: false,
      opensInBrowser: false,
    });
  }
  expect(await saved(page)).toEqual([]);
});

/** What the user can do to the element while its photo is on its way. */
const CHANGES: Array<[string, (page: Page) => Promise<void>]> = [
  [
    "deleted",
    async (page) => {
      await page.keyboard.press("Delete");
      await page.getByRole("button", { name: "Delete element" }).click();
      await expect(outline(page, "one")).toHaveCount(0);
    },
  ],
  [
    "locked",
    async (page) => {
      await row(page, "one").hover();
      await row(page, "one").getByRole("button", { name: /^Lock/ }).click();
      await expect(outline(page, "one")).toHaveClass(/locked/);
    },
  ],
  [
    "given another picture",
    async (page) => {
      await pictureButton(page).click();
      const address = page.getByLabel("Address or path");
      await address.fill("camera.front_door");
      await address.press("Enter");
      await expect(pictureButton(page)).toContainText("camera.front_door");
    },
  ],
];

test("a photo that is on its way does not go into an imported dashboard", async ({
  page,
}) => {
  await open(page, [image("one", 20)]);
  // It has an element with the same id and the same picture.
  const { text } = await exportAs(page, "JSON");
  await outline(page, "one").click();
  await hold(page);
  await choosePhoto(page);
  await uploadWaits(page);

  await importFile(page, text);
  const dialog = page.locator("ods-import-dialog");
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(news(page)).toContainText("The upload was stopped");
  await expect(progress(page)).toHaveCount(0);
  await release(page);
  expect(await pictureOf(page, "one")).toBe("/local/one.png");
});

test("a photo that comes after an undo leaves the redo alone", async ({
  page,
}) => {
  await open(page, [image("one", 20)]);
  await outline(page, "one").click();
  await page.keyboard.press("ArrowRight");
  await hold(page);
  await dropFiles(page, await displayPoint(page, 250, 200));
  await uploadWaits(page);

  await button(page, "Undo").click();
  await release(page);

  await expect(hints(page)).toContainText("“image.png” is not used");
  await expect(button(page, "Redo")).toBeEnabled();
  expect(await items(page)).toHaveLength(1);
});

test("a full dashboard takes no new photo, but another picture", async ({
  page,
}) => {
  const others = Array.from({ length: 255 }, (_, index) =>
    text(`text-${index}`, `Text ${index}`)
  );
  await open(page, [image("one", 160), ...others]);

  await dropFiles(page, await displayPoint(page, 330, 250));
  await expect(hints(page)).toContainText("already has 256 elements");
  expect(await saved(page)).toEqual([]);
  await libraryItem(page, "SVG drawing").click();
  await expect(hints(page)).toContainText("Delete one first");
  await expect(page.locator("ods-svg-dialog")).toHaveCount(0);

  await dropFiles(page, await centerOf(page, "[data-item-id=one].selection"));
  await expect.poll(() => pictureOf(page, "one")).toMatch(UPLOADED);
});

for (const [change, make] of CHANGES) {
  test(`a photo that comes late is not used when its element was ${change}`, async ({
    page,
  }) => {
    await open(page, [image("one", 20), image("two", 160)]);
    await outline(page, "one").click();
    await hold(page);
    await choosePhoto(page);
    await uploadWaits(page);

    await make(page);
    const before = await items(page);
    await release(page);

    await expect(hints(page)).toContainText("“image.png” is not used");
    expect(await items(page)).toEqual(before);
  });
}

test("a new photo leaves the element selected that was chosen meanwhile", async ({
  page,
}) => {
  await open(page, [image("one", 20)]);
  await hold(page);
  await dropFiles(page, await displayPoint(page, 250, 200));
  await uploadWaits(page);

  await outline(page, "one").click();
  await release(page);

  await expect(page.locator(".selection")).toHaveCount(2);
  await expect(outline(page, "one")).toHaveClass(/selected/);
});

test("leaving the dashboard stops the upload", async ({ page }) => {
  await open(page, [image("one", 20)], board("Other", []));
  await outline(page, "one").click();
  await hold(page);
  await choosePhoto(page);
  await uploadWaits(page);

  await button(page, "Dashboards").click();

  await expect(page.locator("ods-app ha-alert.notice")).toContainText(
    "The upload was stopped"
  );
  await release(page);
  await openDashboard(page, "Photos");
  expect(await pictureOf(page, "one")).toBe("/local/one.png");
});

test("says why a photo cannot go there, before anything is sent", async ({
  page,
}) => {
  await open(page, [
    image("locked", 20, { locked: true }),
    image("template", 160, { expressions: { url: "{{ 'a' }}" } }),
  ]);
  const cases: Array<[string, DroppedFile, string]> = [
    ["locked", { name: "a.png", text: PHOTO }, "“Photo locked” is locked"],
    ["template", { name: "a.png", text: PHOTO }, "A template chooses"],
    ["", { name: "a.png", text: "\0\0\0\x18ftypheic" }, "Save it as JPEG"],
    [
      "",
      { name: "a.png", text: PHOTO.slice(0, 60) },
      "may be damaged or incomplete",
    ],
  ];

  for (const [id, file, words] of cases) {
    const at = id
      ? await centerOf(page, `[data-item-id=${id}].selection`)
      : await displayPoint(page, 300, 250);
    await dropFiles(page, at, [file]);
    await expect(hints(page)).toContainText(words);
  }
  expect(await saved(page)).toEqual([]);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a Basic dashboard says that it has no place for a photo", async ({
  page,
}) => {
  await openGallery(page);
  await openGrid(page);
  await dropFiles(page, await centerOf(page, "ods-canvas .canvas"));

  await expect(hints(page)).toContainText("shows Inklets only");
});

test("on a phone the upload fits in German and is cancelled with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openWithDashboards(
    page,
    [board("Photos", [image("one", 20)])] as unknown as Stored,
    { address: "/?lang=de" }
  );
  await page.locator(".dashboard-card").first().click();
  await expect(page.locator("ods-canvas .canvas img")).toBeVisible();
  await outline(page, "one").click();
  await tab(page, "Eigenschaften").click();
  const upload = "Foto hochladen";
  const name = "ein Foto mit einem recht langen Namen aus den Ferien.png";
  await expectOnPhone(button(page, upload));

  await choosePhoto(page, { name, text: PHOTO.slice(0, 60) }, upload);
  const failure = hints(page).locator("ha-alert.hint", { hasText: name });
  await expect(failure).toContainText("beschädigt");
  await expectOnPhone(failure);

  await hold(page);
  await choosePhoto(page, { name, text: PHOTO }, upload);
  await uploadWaits(page);

  await expectOnPhone(page.locator("ods-photo-progress .progress"));
  const cancel = hints(page).getByRole("button", { name: "Abbrechen" });
  await expectOnPhone(cancel);
  await cancel.focus();
  await page.keyboard.press("Enter");

  await expect(progress(page)).toHaveCount(0);
  await expect(news(page)).toContainText("Hochladen wurde abgebrochen");
  await expectOnPhone(news(page));
  await expect(page.locator("ods-app .shell")).toBeFocused();
  await release(page);
  expect(
    await page.locator("ods-image-field .trigger").textContent()
  ).toContain("/local/one.png");
});
