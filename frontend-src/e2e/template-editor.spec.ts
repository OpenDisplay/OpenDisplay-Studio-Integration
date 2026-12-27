import { expect, test, type Page } from "@playwright/test";
import {
  callCount,
  lastCall,
  openDashboard,
  openWithDashboards,
  storedDashboard,
} from "./helpers";
import type { PrimitiveItem } from "../src/types";
import { text } from "./layout-helpers";

/**
 * The template editor of Home Assistant in the properties, with a stand-in for it. Without
 * the element, `expressions.spec.ts` uses the plain text box.
 */

const VALUE = "{{ states('sensor.kitchen_temperature') }}";

const toggle = (page: Page, key: string) =>
  page.locator(`[data-toggle="${key}"]`);
const box = (page: Page, key: string) =>
  page.locator(`textarea[data-expression="${key}"]`);
const editor = (page: Page, key: string) =>
  page.locator(`ha-code-editor[data-expression="${key}"]`);
const typing = (page: Page, key: string) =>
  editor(page, key).getByRole("textbox");
const suggestions = (page: Page) =>
  page.getByRole("listbox").getByRole("option");
const undo = (page: Page) => page.getByRole("button", { name: "Undo" });
const selectReading = (page: Page) =>
  page.locator(".layer-row").filter({ hasText: "Reading" }).first().click();

const openReading = async (page: Page, version = "") => {
  await page.goto(`/?template-editor=${version}`);
  await openDashboard(page, "Hallway overview");
  await selectReading(page);
};

type Request = { dashboard?: { items: Array<Record<string, unknown>> } };

/** The templates of the first element in the last picture that was asked for. */
const drawnExpressions = async (page: Page) => {
  const call = await lastCall(page, "opendisplay_studio/compose_preview");
  return (call as Request | undefined)?.dashboard?.items[0].expressions;
};

test("suggests entities, and its keys are no shortcuts", async ({ page }) => {
  await openReading(page);
  await expect(editor(page, "value")).toBeVisible();
  await expect(page.locator(".layer-row.active")).toBeFocused();

  await toggle(page, "size").click();
  const field = editor(page, "size").getByRole("textbox", { name: "Size" });
  await expect(field).toBeFocused();

  await test.step("by name and by id", async () => {
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.keyboard.type("{{ states('oven");
    await expect(suggestions(page)).toHaveText([/kitchen_power/]);
    await page.keyboard.press("Enter");
    await expect(field).toHaveText("{{ states('sensor.kitchen_power");
    await page.keyboard.type("') }}");
  });

  await test.step("Ctrl+Enter saves and goes on", async () => {
    await page.keyboard.press("Control+Enter");
    await expect
      .poll(() => drawnExpressions(page))
      .toMatchObject({ size: "{{ states('sensor.kitchen_power') }}" });
    await expect(field).toBeFocused();
  });

  await test.step("Escape closes the list, then the field, and it is one step", async () => {
    await page.keyboard.press("Control+a");
    await page.keyboard.type("{{ states('kitchen");
    await expect(suggestions(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(suggestions(page)).toHaveCount(0);
    await expect(field).toBeFocused();
    await page.keyboard.type("') }}");
    await page.keyboard.press("Escape");
    await expect(toggle(page, "size")).toBeFocused();
    await expect
      .poll(() => drawnExpressions(page))
      .toMatchObject({ size: "{{ states('kitchen') }}" });
    await undo(page).click();
    await expect(field).toHaveText("{{ states('sensor.kitchen_power') }}");
  });

  await test.step("Tab goes on, and a text without delimiters is a literal", async () => {
    await field.focus();
    await page.keyboard.press("Tab");
    await expect(toggle(page, "size")).toBeFocused();
    await expect(field).toHaveText("{{ states('sensor.kitchen_power') }}");
    await field.fill("48");
    await page.keyboard.press("Control+Enter");
    await expect(field).toHaveCount(0);
    await expect(toggle(page, "size")).toBeFocused();
  });
});

test("tells what a template gives while it is written", async ({ page }) => {
  await page.clock.install();
  const { primitive, ...reading } = text("reading", "Reading") as PrimitiveItem;
  const item = {
    ...reading,
    primitive: { ...primitive, color: "black" },
    expressions: { value: VALUE },
  };
  await openWithDashboards(
    page,
    [storedDashboard("result", "Result", { items: [item] })],
    { address: "/?template-editor" }
  );
  await openDashboard(page, "Result");
  await selectReading(page);
  const result = page.locator("ods-expression-field [role=status] p:visible");
  const asked = () => callCount(page, "opendisplay_studio/evaluate_template");
  const setState = (state: string) =>
    page.evaluate(
      (value) =>
        window.__ODS_E2E__.setState("sensor.kitchen_temperature", value),
      state
    );
  await expect(editor(page, "value")).toBeVisible();
  await page.clock.runFor(1000);
  expect(await asked()).toBe(0);

  await test.step("from the focus on, with the state of now", async () => {
    await typing(page, "value").focus();
    await expect(result).toHaveText("Now: 21.4");
    await setState("22.5");
    await expect(result).toHaveText("Now: 22.5");
  });

  await test.step("the error while something is missing, before it is saved", async () => {
    await page.keyboard.press("End");
    await page.keyboard.press("Backspace");
    await expect(result).toHaveText(/unexpected end of template/);
    // The undo of the editor is no input for the browser.
    await page.keyboard.press("Control+z");
    await expect(result).toHaveText("Now: 22.5");
    await expect(undo(page)).toBeDisabled();
  });

  await test.step("what is below it stays where it is when the field is left", async () => {
    const below = toggle(page, "color");
    await below.hover();
    const before = await below.boundingBox();
    const count = await asked();
    await page.mouse.down();
    await expect(result).toHaveCount(0);
    await setState("23.5");
    await page.clock.runFor(1000);
    expect(await asked()).toBe(count);
    expect(await below.boundingBox()).toEqual(before);
    await page.mouse.up();
    await expect(result).toHaveText("Now: black");
    await page.keyboard.press("Escape");
    await expect(result).toHaveCount(0);
  });

  await test.step("in words for the visibility", async () => {
    await toggle(page, "visible").click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(
      "{{ is_state('sensor.kitchen_temperature', 'off') }}"
    );
    await expect(result).toHaveText("Now: hidden");
    await setState("off");
    await expect(result).toHaveText("Now: shown");
  });
});

test("its own undo knows only what was typed in this field since it was drawn", async ({
  page,
}) => {
  await openReading(page);
  const field = typing(page, "value");
  // The copy is selected, and has the same template.
  await page.keyboard.press("Control+d");
  await expect(page.locator(".layer-row.active")).not.toHaveText(/^Reading/);

  await test.step("not the steps of another element with the same template", async () => {
    await field.focus();
    await page.keyboard.press("End");
    await page.keyboard.type("X");
    await page.keyboard.press("Backspace");
    await expect(field).toHaveText(VALUE);
    await selectReading(page);
    await field.focus();
    await page.keyboard.press("Control+z");
    await expect(field).toHaveText(VALUE);
  });

  await test.step("the own steps, also after saving", async () => {
    await page.keyboard.press("End");
    await page.keyboard.type("Y");
    await page.keyboard.press("Control+Enter");
    await expect
      .poll(() => drawnExpressions(page))
      .toMatchObject({ value: `${VALUE}Y` });
    await page.keyboard.press("Control+z");
    await expect(field).toHaveText(VALUE);
    await page.keyboard.press("Escape");
  });

  await test.step("not the text from before the undo of Studio", async () => {
    await undo(page).click();
    await expect(field).toHaveText(`${VALUE}Y`);
    await field.focus();
    await page.keyboard.press("Control+z");
    await expect(field).toHaveText(`${VALUE}Y`);
  });
});

test("a template with the line ends of Windows is not saved by looking at it", async ({
  page,
}) => {
  const reading = text("reading", "Reading");
  const expressions = { value: "{% if true %}\r\n21\r\n{% endif %}" };
  const items = [{ ...reading, expressions }];
  await openWithDashboards(
    page,
    [storedDashboard("windows", "Windows", { items })],
    { address: "/?template-editor" }
  );
  await openDashboard(page, "Windows");
  await selectReading(page);
  await expect(typing(page, "value")).toHaveText(/endif/);

  await typing(page, "value").focus();
  await page.keyboard.press("Escape");

  await expect(toggle(page, "value")).toBeFocused();
  await expect(undo(page)).toBeDisabled();
});

test("takes over what was typed and selected while it was loading", async ({
  page,
}) => {
  await openReading(page, "hold");
  await toggle(page, "size").click();
  await expect(box(page, "size")).toBeFocused();
  await expect(editor(page, "size")).toBeHidden();
  await page.keyboard.type("+ 10");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");

  await page.evaluate(() =>
    window.dispatchEvent(new Event("load-template-editor"))
  );

  await expect(box(page, "size")).toHaveCount(0);
  await page.keyboard.type("5");
  await expect(editor(page, "size")).toHaveText("{{ 32+ 5 }}");
  await toggle(page, "x").focus();
  await expect
    .poll(() => drawnExpressions(page))
    .toMatchObject({ size: "{{ 32+ 5 }}" });
  await undo(page).click();
  await expect(editor(page, "size")).toHaveText("{{ 32 }}");
});

test("leaves the text box where it is when it cannot take over", async ({
  page,
}) => {
  await openReading(page, "broken");
  await toggle(page, "size").click();
  await expect(box(page, "size")).toBeFocused();
  await expect(editor(page, "size")).toBeHidden();
  await page.keyboard.type("+ 1");
  await page.keyboard.press("Control+Enter");
  await expect
    .poll(() => drawnExpressions(page))
    .toMatchObject({ size: "{{ 32+ 1 }}" });
});

test("shows its whole list in the sheet of a phone: de", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/?lang=de&template-editor");
  await page
    .locator(".dashboard-card", { hasText: "Hallway overview" })
    .locator(".dashboard-card-open")
    .click();
  await page.getByRole("tab", { name: "Elemente" }).click();
  await selectReading(page);
  await page.getByRole("tab", { name: "Eigenschaften" }).click();
  await toggle(page, "x").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("{{ states('sensor");

  await expect(suggestions(page)).toHaveCount(3);
  await expect(suggestions(page).last()).toBeInViewport({ ratio: 1 });
  await expect(suggestions(page).first()).toBeInViewport({ ratio: 1 });
  const isCutOff = await page
    .locator("ods-inspector .properties")
    .evaluate((panel) => panel.scrollWidth > panel.clientWidth);
  expect(isCutOff).toBe(false);

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(toggle(page, "x")).toBeVisible();
  await expect(toggle(page, "x")).toBeFocused();
});
