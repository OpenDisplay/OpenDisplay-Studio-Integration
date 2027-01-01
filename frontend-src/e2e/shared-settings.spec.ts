import { expect, test, type Page } from "@playwright/test";
import {
  openDashboard,
  openWithDashboards,
  settingsSection,
  widgetVersion,
} from "./helpers";
import {
  board,
  button,
  inklet,
  items,
  outline,
  row,
  text,
} from "./layout-helpers";
import type { PrimitiveItem, StudioItem } from "../src/types";

/** The settings that several selected elements have in common, below their box. */

const colored = (id: string, color: string, x: number): StudioItem => {
  const item = text(id, id) as PrimitiveItem;
  return { ...item, primitive: { ...item.primitive, x, color } } as StudioItem;
};

const icon: StudioItem = {
  id: "icon",
  name: "icon",
  kind: "primitive",
  locked: false,
  hidden: false,
  primitive: {
    type: "icon",
    value: "home",
    x: 200,
    y: 100,
    size: 48,
    fill: "black",
  } as PrimitiveItem["primitive"],
};

const ruled: StudioItem = {
  ...colored("ruled", "black", 120),
  bindings: {
    color: {
      kind: "rules",
      entity: "sensor.living_room_temperature",
      rules: [{ is: "above", value: 25, color: "red" }],
    },
  },
};

const openAll = async (page: Page, content: StudioItem[]) => {
  const dashboard = board("Shared", content, { palette: "bwry" });
  await openWithDashboards(page, [dashboard]);
  await openDashboard(page, "Shared");
  await expect(page.locator(".selection")).toHaveCount(content.length);
  await page.keyboard.press("ControlOrMeta+a");
};

const colorsOf = async (page: Page): Promise<unknown[]> =>
  (await items(page)).map((item) => {
    const values: Record<string, unknown> =
      item.kind === "primitive" ? { ...item.primitive } : {};
    return values.color ?? values.fill;
  });

test("one color goes to texts and icons, and one undo takes it back", async ({
  page,
}) => {
  await openAll(page, [
    colored("first", "black", 5),
    colored("second", "yellow", 60),
    icon,
    ruled,
    { ...colored("fixed", "yellow", 180), locked: true },
  ]);
  const shared = settingsSection(page, /Shared settings/);
  const color = shared.locator('[data-value-field="color"]');
  await expect(color).toHaveText("Mixed");
  await expect(shared).toContainText("1 element is locked");
  await expect(shared).toContainText("a template or a rule decides here");

  await expect(
    page.getByRole("button", { name: "Color: mixed", exact: true })
  ).toBeVisible();
  await color.click();
  const picker = page.locator("ods-color-picker");
  await expect(picker.locator('[aria-pressed="true"]')).toHaveCount(0);
  await picker.getByRole("button", { name: "Red", exact: true }).click();

  const before = ["black", "yellow", "black", "black", "yellow"];
  expect(await colorsOf(page)).toEqual([
    "red",
    "red",
    "red",
    "black",
    "yellow",
  ]);
  await button(page, "Undo").click();
  expect(await colorsOf(page)).toEqual(before);
  await expect(button(page, "Undo")).toBeDisabled();
});

const titled = (
  type: string,
  id: string,
  options: Record<string, string | boolean | number>
): StudioItem => {
  const item = inklet(id, id);
  if (item.kind !== "widget") throw new Error("Not an Inklet");
  item.widget = {
    ...item.widget,
    type,
    version: widgetVersion(type),
    options,
  };
  item.frame = {
    x: 10,
    y: { first: 10, second: 100 }[id] ?? 200,
    width: 150,
    height: 70,
  };
  return item;
};

const optionsOf = async (page: Page, key: string): Promise<unknown[]> =>
  (await items(page)).map((item) =>
    item.kind === "widget" ? item.widget.options[key] : undefined
  );

test("a number and a switch are mixed until all Inklets have the same", async ({
  page,
}) => {
  await openAll(page, [
    titled("section-title", "first", {
      showFrame: true,
      showLine: false,
      cornerRadius: 4,
      font: "rbm.ttf",
      align: "left",
    }),
    titled("section-title", "second", {
      showFrame: true,
      showLine: true,
      cornerRadius: 9,
      font: "ppb.ttf",
      align: "center",
    }),
    titled("section-title", "third", {
      showFrame: true,
      showLine: false,
      cornerRadius: 3,
      align: "left",
    }),
  ]);
  await row(page, "third").click({ modifiers: ["ControlOrMeta"] });
  await expect(page.locator(".selection.selected")).toHaveCount(2);
  const shared = settingsSection(page, /Shared settings/);
  const background = shared.locator('[data-value-field="background"]');
  await background.click();
  await page
    .locator("ods-color-picker")
    .getByRole("button", { name: "Pink" })
    .click();
  await expect(background).toHaveText("Pink");
  await button(page, "Undo").click();
  const radius = shared.getByRole("spinbutton", {
    name: "Corner radius: mixed",
  });
  await expect(radius).toHaveValue("");
  await expect(radius).toHaveAttribute("placeholder", "Mixed");

  await expect(
    shared.getByRole("button", { name: "Font: mixed", exact: true })
  ).toContainText("Mixed");

  // There is no number to count from.
  await radius.press("ArrowUp");
  await radius.press("Tab");
  await expect(button(page, "Undo")).toBeDisabled();
  await radius.fill("6");
  await radius.press("Enter");
  await shared.getByRole("switch", { name: "Show line: mixed" }).check();
  await expect(
    shared.getByRole("switch", { name: "Show line", exact: true })
  ).toBeChecked();
  expect(await optionsOf(page, "showLine")).toEqual([true, true, false]);
  expect(await optionsOf(page, "align")).toEqual(["left", "center", "left"]);

  // What is typed counts before the next action, for the elements it was typed for.
  const same = shared.locator('[data-field="value-cornerRadius"]');
  await same.fill("8");
  await button(page, "Undo").click();
  expect(await optionsOf(page, "cornerRadius")).toEqual([6, 6, 3]);
  await same.fill("9");
  await outline(page, "third").click();
  await expect(page.locator(".selection.selected")).toHaveCount(1);
  expect(await optionsOf(page, "cornerRadius")).toEqual([9, 9, 3]);
});

test("an optional number goes back to automatic, and a hidden option takes no focus", async ({
  page,
}) => {
  const view = "upcoming";
  await openAll(page, [
    titled("calendar", "first", { view, textSize: 18 }),
    titled("calendar", "second", { view, textSize: 24 }),
  ]);
  const shared = settingsSection(page, /Shared settings/);
  const size = shared.locator('[data-field="value-textSize"]');
  await shared.getByRole("button", { name: "Set Text size to Auto" }).click();
  await expect(size).toHaveAttribute("placeholder", "Auto");
  await expect(size).toBeFocused();
  expect(await optionsOf(page, "textSize")).toEqual([null, null]);
  await button(page, "Undo").click();
  expect(await optionsOf(page, "textSize")).toEqual([18, 24]);
  await expect(button(page, "Undo")).toBeDisabled();

  const today = shared.getByRole("switch", { name: /Today only/ });
  await today.focus();
  for (const shown of [0, 1]) {
    await page.keyboard.press("Space");
    await expect(shared.getByLabel("Days to show (upcoming)")).toHaveCount(
      shown
    );
    await expect(today).toBeFocused();
  }

  // The same for a single Inklet.
  await row(page, "first").click();
  const own = page.locator('[data-field="value-textSize"]');
  await expect(own).toHaveValue("18");
  await page
    .locator("ods-inspector details", { has: own })
    .locator("summary")
    .click();
  await own.fill("");
  await own.press("Enter");
  expect(await optionsOf(page, "textSize")).toEqual([null, 24]);
  await button(page, "Undo").click();
  expect(await optionsOf(page, "textSize")).toEqual([18, 24]);
});
