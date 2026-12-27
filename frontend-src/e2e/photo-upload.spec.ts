import { expect, test, type Page } from "@playwright/test";
import { openGrid } from "./basic-helpers";
import { openDashboard, openGallery, openWithDashboards } from "./helpers";
import {
  board,
  button,
  container,
  inklet,
  items,
  namesOf,
  outline,
  row,
} from "./layout-helpers";
import { boxOf, PHONE, tab } from "./narrow-helpers";
import type { Dashboard, PrimitiveItem, StudioItem } from "../src/types";

/** Uploading a photo, by the button of the field and by letting go of a file. */

const JPEG = "\xff\xd8\xff\xe0 a photo";
const FOLDER = "/media/local/opendisplay_studio/";
const UPLOADED = /^\/media\/local\/opendisplay_studio\/image-\w{8}\.jpg$/;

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

const open = async (page: Page, content: StudioItem[], other?: Dashboard) => {
  await openWithDashboards(page, [
    board("Photos", content),
    ...(other ? [other] : []),
  ] as unknown as Parameters<typeof openWithDashboards>[1]);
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
 * to what has taken them while they were over it. Returns whether that was so, and whether the
 * browser would open them instead.
 */
const dropFiles = (
  page: Page,
  { x, y }: { x: number; y: number },
  files: DroppedFile[] = [{ name: "image.jpg", text: JPEG }],
  { letsGo = true } = {}
) =>
  page.evaluate(
    ([clientX, clientY, list, isLetGo]) => {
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
      if (isTaken && isLetGo) send("drop");
      return { isTaken, opensInBrowser: !over.defaultPrevented };
    },
    [x, y, files, letsGo] as const
  );

const middleOf = async (page: Page, selector: string) => {
  const part = page.locator(selector);
  await part.scrollIntoViewIfNeeded();
  const box = await boxOf(part);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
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
  const item = (await items(page)).find((candidate) => candidate.id === id);
  if (item?.kind !== "primitive" || item.primitive.type !== "dlimg") {
    throw new Error(`No image ${id}`);
  }
  return item.primitive.url;
};

const choosePhoto = async (page: Page, name = "image.jpg") => {
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Upload a photo").click();
  await (
    await chooser
  ).setFiles({
    name,
    mimeType: "image/jpeg",
    buffer: Buffer.from(JPEG, "latin1"),
  });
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
    "Uploading “image.jpg”…"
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
    ]),
  ]);

  await test.step("on the field of the selected element", async () => {
    await outline(page, "one").click();
    await dropFiles(page, await middleOf(page, "ods-image-field .trigger"));
    await expect(pictureButton(page)).toContainText(FOLDER);
  });

  await test.step("on another element, which need not be selected", async () => {
    await dropFiles(page, await middleOf(page, "[data-item-id=two].selection"));
    await expect.poll(() => pictureOf(page, "two")).toMatch(UPLOADED);
    await expect(outline(page, "one")).toHaveClass(/selected/);
  });

  await test.step("on the empty canvas, as a new element in one step", async () => {
    await dropFiles(page, await displayPoint(page, 200, 150), [
      { name: "image.jpg", text: JPEG },
      { name: "other.jpg", text: JPEG },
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
      .toEqual(["First", expect.stringMatching(/^dlimg_/), "Last"]);
    await expect(page.locator(".insertion-marker")).toHaveCount(0);
  });
});

test("a file beside the places for it is not opened by the browser", async ({
  page,
}) => {
  await open(page, [image("one", 20)]);

  for (const place of [
    "ods-header header",
    "ods-library .catalog-item >> nth=0",
    ".layer-row",
  ]) {
    const box = await boxOf(page.locator(place));
    expect(await dropFiles(page, { x: box.x + 60, y: box.y + 15 })).toEqual({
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

    await expect(hints(page)).toContainText("“image.jpg” is not used");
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
  expect(await saved(page)).toEqual([]);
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
    ["locked", { name: "a.jpg", text: JPEG }, "“Photo locked” is locked"],
    ["template", { name: "a.jpg", text: JPEG }, "A template chooses"],
    ["", { name: "a.jpg", text: "\0\0\0\x18ftypheic" }, "Save it as JPEG"],
  ];

  for (const [id, file, words] of cases) {
    const at = id
      ? await middleOf(page, `[data-item-id=${id}].selection`)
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
  await dropFiles(page, await middleOf(page, "ods-canvas .canvas"));

  await expect(hints(page)).toContainText("shows Inklets only");
});

test("on a phone the upload fits and is cancelled with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await open(page, [image("one", 20)]);
  await outline(page, "one").click();
  await tab(page, "Properties").click();
  await hold(page);
  await choosePhoto(page, "a photo with quite a long name of a holiday.jpg");
  await uploadWaits(page);

  const card = await boxOf(progress(page));
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(PHONE.width);
  const cancel = hints(page).getByRole("button", { name: "Cancel" });
  await cancel.focus();
  await page.keyboard.press("Enter");

  await expect(progress(page)).toHaveCount(0);
  await expect(news(page)).toContainText("The upload was stopped");
  await expect(page.locator("ods-app .shell")).toBeFocused();
  await expect(pictureButton(page)).toContainText("/local/one.png");
  await release(page);
  expect(await saved(page)).toEqual([]);
});
