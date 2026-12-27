import { expect, test, type Page } from "@playwright/test";
import {
  openDashboard,
  openWithDashboards,
  settingsSection,
  widgetVersion,
} from "./helpers";
import { board, button, inklet, items, text } from "./layout-helpers";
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

test("a number and a switch are mixed until all Inklets have the same", async ({
  page,
}) => {
  const title = (
    id: string,
    options: Record<string, string | boolean | number>
  ) => {
    const item = inklet(id, id);
    if (item.kind !== "widget") throw new Error("Not an Inklet");
    item.widget.version = widgetVersion("section-title");
    Object.assign(item.widget.options, options);
    return item;
  };
  await openAll(page, [
    title("first", {
      showFrame: true,
      showLine: false,
      cornerRadius: 4,
      align: "left",
    }),
    title("second", {
      showFrame: true,
      showLine: true,
      cornerRadius: 9,
      align: "center",
    }),
  ]);
  const shared = settingsSection(page, /Shared settings/);
  const radius = shared.locator('[data-field="value-cornerRadius"]');
  await expect(radius).toHaveValue("");
  await expect(radius).toHaveAttribute("placeholder", "Mixed");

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

  const options = (await items(page)).map((item) =>
    item.kind === "widget" ? item.widget.options : {}
  );
  expect(options).toEqual([
    expect.objectContaining({
      showLine: true,
      cornerRadius: 6,
      align: "left",
    }),
    expect.objectContaining({
      showLine: true,
      cornerRadius: 6,
      align: "center",
    }),
  ]);
});
