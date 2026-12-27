import { expect, test, type Page } from "@playwright/test";
import {
  libraryItem,
  onCommand,
  openDashboard,
  openGallery,
  openKitchen,
} from "./helpers";
import {
  PREVIEW,
  board,
  button,
  container,
  expectNothingChanged,
  inklet,
  items,
  outline,
  placeOf,
  pointAt,
  row,
  text,
} from "./layout-helpers";
import type { StudioItem } from "../src/types";

/**
 * A primitive is turned by dragging the round handle above its frame, or by typing the
 * angle. The frame turns with it; the handles that resize an upright box are gone.
 */

const rotationField = (page: Page) =>
  page.getByRole("spinbutton", { name: "Rotation", exact: true });

const selection = (page: Page) => page.locator(".selection.selected");

const rotateHandle = (page: Page) =>
  selection(page).locator("[data-rotate-handle]");

/** The middle of the selected item's frame on screen, which is where it turns about. */
const frameCenter = async (page: Page) => {
  const box = await selection(page).boundingBox();
  if (!box) throw new Error("Nothing is selected");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

interface Turn {
  /** Degrees clockwise from straight up, where the pointer ends. */
  degrees: number;
  shift?: boolean;
}

/** Take the rotate handle and carry the pointer round to the given angle. */
const dragRotateHandle = async (page: Page, { degrees, shift }: Turn) => {
  const center = await frameCenter(page);
  const handle = await rotateHandle(page).boundingBox();
  if (!handle) throw new Error("The rotate handle is not visible");
  const radius = 120;
  const radians = (degrees * Math.PI) / 180;
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2
  );
  await page.mouse.down();
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.move(
    center.x + radius * Math.sin(radians),
    center.y - radius * Math.cos(radians),
    { steps: 12 }
  );
  if (shift) await page.keyboard.up("Shift");
  await page.mouse.up();
};

/** A click where the pointer is. */
const press = async (page: Page) => {
  await page.mouse.down();
  await page.mouse.up();
};

const turnOf = async (page: Page) =>
  Number((await rotationField(page).inputValue()) || 0);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await openKitchen(page);
  await libraryItem(page, "Rectangle").click();
});

test("dragging the rotate handle round to the right turns it a quarter", async ({
  page,
}) => {
  await expect(rotateHandle(page)).toBeVisible();
  await expect(selection(page).locator("[data-resize-handle]")).toHaveCount(8);
  expect(await rotationField(page).inputValue()).toBe("");

  await dragRotateHandle(page, { degrees: 87 });

  expect(await turnOf(page)).toBe(90);
});

test("the frame turns with the item", async ({ page }) => {
  await dragRotateHandle(page, { degrees: 90 });

  await expect(selection(page)).toHaveClass(/turned/);
  await expect(selection(page)).toHaveAttribute(
    "style",
    /transform: rotate\(\d+deg\)/
  );
});

test("Shift snaps the turn to steps of 15 degrees", async ({ page }) => {
  await dragRotateHandle(page, { degrees: 52, shift: true });

  expect(await turnOf(page)).toBe(45);
});

test("a turned primitive loses the resize handles but keeps the rotate handle", async ({
  page,
}) => {
  await dragRotateHandle(page, { degrees: 30 });

  await expect(selection(page).locator("[data-resize-handle]")).toHaveCount(0);
  await expect(rotateHandle(page)).toBeVisible();
});

test("turning it back to upright brings the resize handles back", async ({
  page,
}) => {
  await rotationField(page).fill("40");
  await rotationField(page).press("Enter");
  await expect(selection(page).locator("[data-resize-handle]")).toHaveCount(0);

  await rotationField(page).fill("");
  await rotationField(page).press("Enter");

  await expect(selection(page).locator("[data-resize-handle]")).toHaveCount(8);
});

test("the whole turn is one step of the history", async ({ page }) => {
  await dragRotateHandle(page, { degrees: 90 });
  expect(await turnOf(page)).not.toBe(0);

  await page.getByRole("button", { name: "Undo" }).click();

  expect(await rotationField(page).inputValue()).toBe("");
  await expect(selection(page)).not.toHaveClass(/turned/);
});

test("Escape puts the item back as it was", async ({ page }) => {
  const center = await frameCenter(page);
  const handle = await rotateHandle(page).boundingBox();
  if (!handle) throw new Error("The rotate handle is not visible");
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(center.x + 120, center.y, { steps: 8 });
  expect(await turnOf(page)).not.toBe(0);

  await page.keyboard.press("Escape");
  await page.mouse.up();

  expect(await rotationField(page).inputValue()).toBe("");
});

test("typing an angle turns the frame about its middle", async ({ page }) => {
  const before = await frameCenter(page);

  await rotationField(page).fill("45");
  await rotationField(page).press("Enter");

  await expect(selection(page)).toHaveClass(/turned/);
  const after = await frameCenter(page);
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.y).toBeCloseTo(before.y, 0);
});

test("a new element is turned before there is a picture of it", async ({
  page,
}) => {
  await onCommand(page, PREVIEW, "wait");
  await libraryItem(page, "Rectangle").click();

  await dragRotateHandle(page, { degrees: 87 });

  expect(await turnOf(page)).toBe(90);
});

test("a turn that comes back to its start changes nothing", async ({
  page,
}) => {
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [board("Old", [text("old", "Old")])]
  );
  await openGallery(page);
  await openDashboard(page, "Old");
  await row(page, "old").click();
  const center = await frameCenter(page);
  await rotateHandle(page).hover();
  await page.mouse.down();
  await page.mouse.move(center.x + 120, center.y, { steps: 8 });
  expect(await turnOf(page)).not.toBe(0);

  await page.mouse.move(center.x, center.y - 120, { steps: 8 });
  await page.mouse.up();

  await expectNothingChanged(page);
});

test("a container is turned by a quarter, also inside another one", async ({
  page,
}) => {
  const inner = container("inner", "Inner", 60, undefined, [], {
    x: 70,
    width: 60,
  });
  const outer = container("outer", "Outer", 100, undefined, [inner], {
    x: 100,
    width: 200,
  });
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [board("Nested", [{ ...outer, height: 100 }])]
  );
  await openGallery(page);
  await openDashboard(page, "Nested");
  const angle = (degrees: string) =>
    page.getByRole("button", { name: degrees, exact: true });

  await row(page, "outer").click();
  await dragRotateHandle(page, { degrees: 70 });
  await expect(angle("90°")).toHaveAttribute("aria-pressed", "true");
  await expect(rotateHandle(page)).toBeVisible();

  // It is seen at 90 degrees already, and turns from there about the middle that is seen.
  await row(page, "inner").click();
  await dragRotateHandle(page, { degrees: 170 });
  await expect(angle("90°")).toHaveAttribute("aria-pressed", "true");
  expect(await outline(page, "inner").getAttribute("style")).toContain(
    "rotate(180deg)"
  );
});

test("a turned Inklet in a turned container is selected where it is seen", async ({
  page,
}) => {
  const frame = { x: 10, y: 30, width: 60, height: 24 };
  const title = { ...inklet("title", "Title"), frame, rotation: 90 };
  // It turns about (200, 110). Upright the Inklet has its middle at (140, 102).
  const box = {
    ...container("box", "Box", 60, undefined, [title], { x: 100, width: 200 }),
    height: 100,
    rotation: 90,
  };
  const squeezed = inklet("squeezed", "Squeezed");
  const column = {
    ...container("column", "Column", 200, { display: "flex" }, [squeezed]),
    rotation: 90,
  };
  const placed = {
    ...text("placed", "Placed"),
    expressions: { x: "{{ 300 }}" },
  };
  await page.addInitScript(
    (promo) => {
      window.__ODS_PROMO__ = promo;
    },
    {
      dashboards: [board("Turned", [box, column, placed])],
      // The template and the layout have put them there.
      bounds: {
        placed: { x: 300, y: 5, width: 60, height: 20 },
        column: { x: 40, y: 200, width: 300, height: 60 },
        squeezed: { x: 40, y: 200, width: 300, height: 0 },
      },
    }
  );
  await openGallery(page);
  await openDashboard(page, "Turned");

  await pointAt(page, 208, 50);
  await press(page);

  await expect(outline(page, "title")).toHaveClass(/selected/);
  expect(await placeOf(outline(page, "title"))).toEqual([178, 38, 60, 24]);
  expect(await placeOf(outline(page, "box"))).toEqual([150, 10, 100, 200]);

  await pointAt(page, 140, 102);
  await press(page);

  await expect(selection(page)).toHaveCount(0);

  await row(page, "squeezed").click();
  const [, , width, height] = await placeOf(
    outline(page, "squeezed").locator(".selection-size")
  );
  expect(width).toBeGreaterThan(height);

  await row(page, "title").click();
  await row(page, "placed").click({ modifiers: ["Shift"] });
  const properties = page.locator("ods-inspector .field-grid");
  await expect(page.locator(".multi-selection")).toContainText("182 × 57");
  await expect(properties.getByLabel("Width")).toHaveValue("182");
});

test("a Text in an entered group that is turned follows the pointer", async ({
  page,
}) => {
  const line: StudioItem = {
    ...text("line", "Line"),
    primitive: { type: "line", x_start: 20, y_start: 80, x_end: 90, y_end: 90 },
  };
  const group = {
    ...container(
      "group",
      "Group",
      60,
      undefined,
      [text("title", "Title"), line],
      {
        x: 100,
        width: 200,
        grouped: true,
      }
    ),
    height: 100,
    rotation: 90,
  };
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [board("Turned", [group], { snapSize: 1 })]
  );
  await openGallery(page);
  await openDashboard(page, "Turned");
  // The top left corner of the group is seen at the top right.
  const title = outline(page, "title");
  const [x, y, width, height] = await placeOf(title);
  const center = [x + width / 2, y + height / 2] as const;
  await pointAt(page, ...center);
  await title.dblclick();
  await title.click();
  await expect(title).toHaveClass(/selected/);

  // Ctrl keeps the middle of the group from pulling it.
  await page.mouse.down();
  await page.keyboard.down("Control");
  await pointAt(page, center[0] - 23, center[1] + 41);
  await page.mouse.up();
  await page.keyboard.up("Control");

  await expect
    .poll(() => placeOf(title))
    .toEqual([x - 23, y + 41, width, height]);
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => placeOf(title))
    .toEqual([x - 22, y + 41, width, height]);
  await expect(selection(page).locator("[data-resize-handle]")).toHaveCount(8);

  // The points of a line stay off.
  await row(page, "line").click();
  await expect(outline(page, "line")).toHaveClass(/selected/);
  await expect(page.locator("[data-point-handle]")).toHaveCount(0);
});

test("a Text that is dragged out of something turned stays as it is seen", async ({
  page,
}) => {
  // Without its letters in a picture, a Text with an odd side is shown half a pixel beside.
  const box = {
    ...container("box", "Box", 60, undefined, [text("title", "Titles")], {
      x: 100,
      width: 200,
    }),
    height: 100,
    rotation: 90,
  };
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [board("Turned", [box], { snapSize: 1 })]
  );
  await openGallery(page);
  await openDashboard(page, "Turned");
  const title = outline(page, "title");
  await row(page, "title").click();
  const start = await placeOf(title);
  const [x, y, width, height] = start;
  expect(height).toBeGreaterThan(width);

  // Ctrl keeps the lines of the others from pulling it.
  await pointAt(page, x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.keyboard.down("Control");
  await pointAt(page, x + width / 2 + 60, y + height / 2 + 100);
  await page.mouse.up();
  await page.keyboard.up("Control");

  await expect(row(page, "title")).toHaveAttribute("data-depth", "0");
  await expect
    .poll(() => placeOf(title))
    .toEqual([x + 60, y + 100, width, height]);
  await expect(rotationField(page)).toHaveValue("90");
  await button(page, "Undo").click();
  await expect(row(page, "title")).toHaveAttribute("data-depth", "1");
  await expect.poll(() => placeOf(title)).toEqual(start);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a new element is turned with the container it is let go in", async ({
  page,
}) => {
  const box = {
    ...container("box", "Box", 60, undefined, [text("title", "Title")], {
      x: 100,
      width: 200,
    }),
    height: 100,
    rotation: 90,
  };
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [
      board("Turned", [
        box,
        text("free", "Free"),
        { ...inklet("clock", "Clock"), rotation: 90 },
      ]),
    ]
  );
  await openGallery(page);
  await openDashboard(page, "Turned");

  // Its size is known at once; a Text is measured only after it is let go.
  await libraryItem(page, "Rectangle").hover();
  await page.mouse.down();
  // In the box as it is seen, but below it as it is stored.
  await pointAt(page, 200, 190);
  await expect(outline(page, "box")).toHaveClass(/drop-target/);
  await pointAt(page, 200, 150);
  await page.mouse.up();

  await expect(page.locator(".layer-row")).toHaveCount(5);
  await expect(page.locator(".layer-row.active")).toHaveAttribute(
    "data-depth",
    "1"
  );
  await expect(rotationField(page)).toHaveValue("");
  const added = page.locator(".selection.selected");
  const [x, y, width, height] = await placeOf(added);
  expect(height).toBeGreaterThan(width);
  expect(Math.abs(x + width / 2 - 200)).toBeLessThanOrEqual(1);
  expect(Math.abs(y + height / 2 - 150)).toBeLessThanOrEqual(1);

  await row(page, "title").click();
  await expect(page.locator("ods-inspector .locked-notice")).toHaveCount(0);
  await expect(page.locator(".turned-lock")).toHaveCount(0);
  await expect(rotateHandle(page)).toBeVisible();
  await page.keyboard.press("Control+d");
  await expect(page.locator(".layer-row")).toHaveCount(6);

  const reason = "These elements are not all in the same rotated container.";
  await row(page, "title").click();
  await row(page, "free").click({ modifiers: ["Shift"] });
  await expect(outline(page, "title").locator(".turned-lock")).toHaveAttribute(
    "title",
    new RegExp(reason)
  );
  await expect(page.locator("ods-inspector .locked-notice")).toContainText(
    reason
  );

  // Nothing is off for a turned Inklet itself.
  await row(page, "clock").click();
  await expect(selection(page).locator("[data-resize-handle]")).toHaveCount(8);
  await expect(page.locator(".turned-lock")).toHaveCount(0);
});

/** Opens a dashboard with one upright Inklet and selects it. */
const selectUprightInklet = async (page: Page) => {
  const frame = { x: 100, y: 100, width: 80, height: 40 };
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [board("Upright", [{ ...inklet("clock", "Clock"), frame }])]
  );
  await openGallery(page);
  await openDashboard(page, "Upright");
  await row(page, "clock").click();
};

test("the button turns an Inklet by 90 degrees, and one undo takes it back", async ({
  page,
}) => {
  await selectUprightInklet(page);
  const frame = outline(page, "clock");
  expect(await placeOf(frame)).toEqual([100, 100, 80, 40]);

  await button(page, "Turn 90° to the right").click();

  await expect.poll(() => placeOf(frame)).toEqual([120, 80, 40, 80]);
  await button(page, "Undo").click();
  await expect.poll(() => placeOf(frame)).toEqual([100, 100, 80, 40]);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a turned Inklet is resized by the square that is seen", async ({
  page,
}) => {
  await selectUprightInklet(page);
  await button(page, "Turn 90° to the right").click();
  const frame = outline(page, "clock");
  await expect.poll(() => placeOf(frame)).toEqual([120, 80, 40, 80]);

  // What is its upper edge upright is seen on the right.
  await frame.locator('[data-resize-handle="n"]').hover();
  await page.mouse.down();
  await pointAt(page, 220, 120);
  await page.mouse.up();

  await expect.poll(() => placeOf(frame)).toEqual([120, 80, 100, 80]);
  const properties = page.locator("ods-inspector");
  await expect(properties.getByLabel("Height")).toHaveValue("100");
  await expect(properties.getByLabel("Width")).toHaveValue("80");
});

test("a resize goes by the picture it began with", async ({ page }) => {
  const box: StudioItem = {
    id: "box",
    name: "Box",
    kind: "primitive",
    locked: false,
    hidden: false,
    primitive: {
      type: "rectangle",
      x_start: 100,
      y_start: 100,
      x_end: 179,
      y_end: 139,
      rotation: 90,
    },
    expressions: { rotation: "{{ 90 }}" },
  };
  await page.addInitScript(
    (dashboards) => {
      window.__ODS_PROMO__ = { dashboards };
    },
    [board("Driven", [box])]
  );
  await openGallery(page);
  await openDashboard(page, "Driven");
  await row(page, "box").click();
  const frame = outline(page, "box");
  await expect.poll(() => placeOf(frame)).toEqual([120, 80, 40, 80]);

  // The template gives another angle now, and the next picture waits for `show-picture`.
  await page.evaluate(() => {
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: { callWS: (message: { type: string }) => Promise<object> };
    };
    const { hass } = panel;
    const callWS = async (message: { type: string }): Promise<object> => {
      const reply = await hass.callWS(message);
      if (!message.type.endsWith("compose_preview")) return reply;
      document.body.dataset.picture = "waiting";
      await new Promise((resolve) => {
        window.addEventListener("show-picture", resolve, { once: true });
      });
      return { ...reply, itemRotations: { box: 37 } };
    };
    panel.hass = { ...hass, callWS };
  });
  const square = frame.locator('[data-resize-handle="n"]');
  await square.hover();
  await page.mouse.down();
  await pointAt(page, 200, 120);
  await page.mouse.up();
  await expect(page.locator('body[data-picture="waiting"]')).toBeAttached();

  await square.hover();
  await page.mouse.down();
  await pointAt(page, 210, 120);
  await page.evaluate(() => window.dispatchEvent(new Event("show-picture")));
  await expect(frame).toHaveAttribute("style", /rotate\(37deg\)/);
  await pointAt(page, 220, 120);
  await page.mouse.up();

  // 100 wide as it was seen, from 120 to 220, about (170, 120).
  expect((await items(page))[0]).toMatchObject({
    primitive: { x_start: 130, y_start: 70, x_end: 209, y_end: 169 },
  });
});

test("the properties turn an Inklet, and turn it back", async ({ page }) => {
  await selectUprightInklet(page);
  const option = (degrees: string) =>
    page
      .getByRole("group", { name: "Rotation" })
      .getByRole("button", { name: degrees, exact: true });
  const hint = page.getByText("Position and size are those before turning.");
  await expect(hint).toHaveCount(0);

  await option("270°").click();

  await expect
    .poll(() => placeOf(outline(page, "clock")))
    .toEqual([120, 80, 40, 80]);
  await expect(hint).toBeVisible();
  await expect(option("270°")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("ods-inspector").getByLabel("Width")).toHaveValue(
    "80"
  );
  await option("0°").click();
  await expect(hint).toHaveCount(0);
  expect((await items(page))[0]).not.toHaveProperty("rotation");
});
