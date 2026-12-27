import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  defineLater,
  lastCall,
  libraryItem,
  openDashboard,
  openGallery,
} from "./helpers";

/**
 * Any field can hold an expression beside its literal. The `{}` toggle switches a field
 * between the two, and an expression on a position or size field takes that
 * part of the item away from the mouse.
 */

const reading = (page: Page) =>
  page.locator('.selection[data-item-id="reading"]');
const toggle = (page: Page, key: string) =>
  page.locator(`[data-toggle="${key}"]`);
const editor = (page: Page, key: string): Locator =>
  page.locator(`textarea[data-expression="${key}"]`);

const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  return (await lastCall(page, "opendisplay_studio/update_dashboard")) as {
    dashboard: { items: Array<Record<string, unknown>> };
  };
};

test.beforeEach(async ({ page }) => {
  await openGallery(page);
  await openDashboard(page, "Hallway overview");
  await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
});

test("shows which fields have expressions and offers one for visibility", async ({
  page,
}) => {
  await test.step("shows existing expressions and literal fields", async () => {
    await expect(editor(page, "value")).toHaveValue(
      "{{ states('sensor.kitchen_temperature') }}"
    );
    await expect(toggle(page, "value")).toHaveAttribute("aria-pressed", "true");
    await expect(toggle(page, "x")).toHaveAttribute("aria-pressed", "false");
    await expect(editor(page, "x")).toHaveCount(0);
  });

  await test.step("offers an expression for visibility", async () => {
    await toggle(page, "visible").click();

    await expect(editor(page, "visible")).toHaveValue("{{ true }}");
  });
});

test("switching a field on starts from its current value and keeps the literal", async ({
  page,
}) => {
  await toggle(page, "size").click();

  await expect(editor(page, "size")).toHaveValue("{{ 32 }}");
  const saved = await save(page);
  expect(saved.dashboard.items[0]).toMatchObject({
    expressions: {
      value: "{{ states('sensor.kitchen_temperature') }}",
      size: "{{ 32 }}",
    },
    primitive: { size: 32 },
  });
});

test("switching a field off returns to its literal, and undo brings the expression back", async ({
  page,
}) => {
  await toggle(page, "value").click();

  await expect(editor(page, "value")).toHaveCount(0);
  await expect(toggle(page, "value")).toHaveAttribute("aria-pressed", "false");
  const saved = await save(page);
  expect(saved.dashboard.items[0]).not.toHaveProperty("expressions");

  await page.keyboard.press("Control+z");
  await expect(editor(page, "value")).toHaveCount(1);
});

test("commits an edited expression on blur, exactly as typed", async ({
  page,
}) => {
  await toggle(page, "size").click();
  await editor(page, "size").fill("{{ (states('sensor.a') | int) * 2 }}");
  await editor(page, "size").blur();

  const saved = await save(page);
  expect(saved.dashboard.items[0]).toMatchObject({
    expressions: { size: "{{ (states('sensor.a') | int) * 2 }}" },
  });
});

test("returns to the literal when the delimiters are cleared", async ({
  page,
}) => {
  await toggle(page, "size").click();
  await editor(page, "size").fill("48");
  await editor(page, "size").blur();

  await expect(editor(page, "size")).toHaveCount(0);
  const saved = await save(page);
  expect(saved.dashboard.items[0]).not.toHaveProperty("expressions.size");
});

test.describe("locks", () => {
  const dragBy = async (page: Page, dx: number, dy: number) => {
    const box = await reading(page).boundingBox();
    if (!box) throw new Error("The element is not visible");
    // From the centre: the corners are resize handles.
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + dx, centre.y + dy, { steps: 6 });
    await page.mouse.up();
    return box;
  };

  test("an item can be dragged while no position field is an expression", async ({
    page,
  }) => {
    const before = await reading(page).boundingBox();

    await dragBy(page, 60, 40);

    const after = await reading(page).boundingBox();
    expect(after?.x).toBeGreaterThan((before?.x ?? 0) + 20);
  });

  test("an expression on x pins the item and says why", async ({ page }) => {
    await toggle(page, "x").click();
    const before = await reading(page).boundingBox();

    await dragBy(page, 60, 40);

    const after = await reading(page).boundingBox();
    expect(after).toEqual(before);
    await expect(reading(page).locator(".expression-lock")).toHaveAttribute(
      "title",
      "Position is driven by an expression (x)"
    );
  });

  test("the badge of an expression stays where it is when the item is selected", async ({
    page,
  }) => {
    await toggle(page, "x").click();
    await page.keyboard.press("Escape");
    await expect(toggle(page, "x")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(reading(page)).not.toHaveClass(/selected/);
    const badge = reading(page).locator(".expression-lock");
    const before = await badge.boundingBox();

    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
    await expect(reading(page)).toHaveClass(/selected/);
    const after = await badge.boundingBox();

    expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
    expect(after?.y).toBeCloseTo(before?.y ?? 0, 0);
  });

  test("only a size expression takes away the resize handles", async ({
    page,
  }) => {
    await test.step("a text expression leaves the handles available", async () => {
      await expect(reading(page).locator(".expression-lock")).toHaveCount(0);
      await expect(reading(page).locator("[data-resize-handle]")).toHaveCount(
        8
      );
    });

    await test.step("a size expression locks only resizing", async () => {
      await expect(reading(page).locator("[data-resize-handle]")).toHaveCount(
        8
      );

      await toggle(page, "size").click();

      await expect(reading(page).locator("[data-resize-handle]")).toHaveCount(
        0
      );
      await expect(reading(page).locator(".expression-lock")).toHaveCount(0);
    });
  });
});

test.describe("the template editor of Home Assistant", () => {
  const typed = (page: Page, key: string) =>
    page.locator(`ha-code-editor[data-expression="${key}"]`);
  const suggestions = (page: Page) => page.getByRole("option");
  const undo = (page: Page) => page.getByRole("button", { name: "Undo" });
  const openReading = async (page: Page, query: string) => {
    await page.goto(query);
    await openDashboard(page, "Hallway overview");
    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
  };
  const savedExpressions = async (page: Page) =>
    (await save(page)).dashboard.items[0].expressions;

  test("suggests entities, and its keys are no shortcuts", async ({ page }) => {
    await openReading(page, "/?template-editor");
    await expect(typed(page, "value")).toBeVisible();
    await expect(page.locator(".layer-row.active")).toBeFocused();

    await toggle(page, "size").click();
    const field = typed(page, "size").getByRole("textbox", { name: "Size" });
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
      await expect(field).toBeFocused();
      expect(await savedExpressions(page)).toMatchObject({
        size: "{{ states('sensor.kitchen_power') }}",
      });
    });

    await test.step("Escape closes the list, then the field, and it is one step", async () => {
      await field.focus();
      await page.keyboard.press("Control+a");
      await page.keyboard.type("{{ 'kitchen");
      await expect(suggestions(page)).toHaveCount(2);
      await page.keyboard.press("Escape");
      await expect(suggestions(page)).toHaveCount(0);
      await expect(field).toBeFocused();
      await page.keyboard.type("' }}");
      await page.keyboard.press("Escape");
      await expect(toggle(page, "size")).toBeFocused();
      await expect(reading(page)).toHaveClass(/selected/);
      expect(await savedExpressions(page)).toMatchObject({
        size: "{{ 'kitchen' }}",
      });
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

  test("takes over what was typed while it was loading", async ({ page }) => {
    await openReading(page, "/?template-editor=hold");
    await toggle(page, "size").click();
    await expect(editor(page, "size")).toBeFocused();
    await page.keyboard.type("+ 1");

    await page.evaluate(() =>
      window.dispatchEvent(new Event("load-template-editor"))
    );

    await expect(editor(page, "size")).toHaveCount(0);
    await page.keyboard.type("0");
    await expect(typed(page, "size")).toHaveText("{{ 32+ 10 }}");
    await toggle(page, "x").focus();
    expect(await savedExpressions(page)).toMatchObject({
      size: "{{ 32+ 10 }}",
    });
    await undo(page).click();
    await expect(typed(page, "size")).toHaveText("{{ 32 }}");
  });

  test("shows its whole list in the sheet of a phone: de", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/?lang=de&template-editor");
    await page
      .locator(".dashboard-card", { hasText: "Hallway overview" })
      .locator(".dashboard-card-open")
      .click();
    await page.getByRole("tab", { name: "Elemente" }).click();
    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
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
});

test.describe("the value of an entity", () => {
  const picker = (page: Page) =>
    page.getByRole("button", { name: "Entity", exact: true });
  const pick = async (page: Page, entity: string) => {
    await page.getByRole("option", { name: entity, exact: true }).click();
    await expect(picker(page)).toHaveText(entity);
  };
  const setting = (page: Page, name: string) =>
    page.locator("ods-entity-field").getByLabel(name, { exact: true });
  const undo = (page: Page) => page.getByRole("button", { name: "Undo" });

  test("is picked for a text, and each change is one undo step", async ({
    page,
  }) => {
    await test.step("the entity replaces the template", async () => {
      await page.getByRole("button", { name: "Show an entity" }).click();
      await pick(page, "sensor.kitchen_temperature");
      await expect(editor(page, "value")).toHaveCount(0);
    });

    await test.step("decimals, unit and the texts around it are stored", async () => {
      await setting(page, "Decimals").selectOption("1");
      await setting(page, "Unit").selectOption("Own");
      await expect(setting(page, "Own unit")).toHaveValue("°C");
      await setting(page, "Before").fill("Kitchen: ");
      await setting(page, "Before").press("Tab");
      await expect(setting(page, "After")).toBeFocused();

      const saved = await save(page);
      expect(saved.dashboard.items[0]).toMatchObject({
        primitive: { value: "21.4" },
        bindings: {
          value: {
            kind: "entity",
            entity: "sensor.kitchen_temperature",
            decimals: 1,
            unit: { text: "°C" },
            before: "Kitchen: ",
            after: "",
          },
        },
      });
      expect(saved.dashboard.items[0]).not.toHaveProperty("expressions");
    });

    await test.step("each of them is a step back and forward", async () => {
      const redo = page.getByRole("button", { name: "Redo" });
      await undo(page).click();
      await expect(setting(page, "Before")).toHaveValue("");
      await expect(setting(page, "Own unit")).toHaveValue("°C");
      await undo(page).click();
      await expect(setting(page, "Unit")).toHaveValue("auto");
      await expect(setting(page, "Decimals")).toHaveValue("1");
      await undo(page).click();
      await expect(setting(page, "Decimals")).toHaveValue("auto");
      await redo.click();
      await expect(setting(page, "Decimals")).toHaveValue("1");
      await expect(setting(page, "Unit")).toHaveValue("auto");
      await redo.click();
      await expect(setting(page, "Own unit")).toHaveValue("°C");
    });

    await test.step("a late choice does not reach another text", async () => {
      const pickerElement = () =>
        page.locator("ha-entity-picker").elementHandle();
      const choose = (late: Awaited<ReturnType<typeof pickerElement>>) =>
        late?.evaluate((element) =>
          element.dispatchEvent(
            new CustomEvent("value-changed", {
              detail: { value: "sensor.kitchen_power" },
            })
          )
        );
      const reading = page.locator(".layer-row", { hasText: "Reading" });
      const first = await pickerElement();
      await reading.focus();
      await page.keyboard.press("Control+d");
      await expect(page.locator(".layer-row.active")).not.toContainText(
        "Reading"
      );
      await choose(first);
      await expect(picker(page)).toHaveText("sensor.kitchen_temperature");
      await undo(page).click();

      await reading.click();
      const second = await pickerElement();
      await libraryItem(page, "Text").click();
      const show = page.getByRole("button", { name: "Show an entity" });
      await expect(show).toBeVisible();
      await choose(second);
      await expect(show).toBeVisible();
      await undo(page).click();
      await reading.click();
      await expect(picker(page)).toHaveText("sensor.kitchen_temperature");
    });

    await test.step("the old text comes back, and cannot be emptied", async () => {
      await page.getByRole("button", { name: "Write text instead" }).click();
      const text = page.getByRole("textbox", { name: "Text", exact: true });
      await expect(text).toBeFocused();
      await expect(text).toHaveValue("21.4");
      await text.fill("");
      await text.blur();
      await expect(text).toHaveValue("21.4");
      await undo(page).click();
      await expect(picker(page)).toHaveText("sensor.kitchen_temperature");
    });

    await test.step("a template starts from the entity", async () => {
      await toggle(page, "value").click();
      await expect(editor(page, "value")).toHaveValue(
        "{{ states('sensor.kitchen_temperature') }} °C"
      );
      await expect(picker(page)).toHaveCount(0);
    });
  });

  test("changes nothing until one is picked", async ({ page }) => {
    const template = "{{ states('sensor.kitchen_temperature') }}";
    const list = page.getByRole("dialog", { name: "Entity" });
    const loadPicker = () =>
      page.evaluate(() =>
        window.dispatchEvent(new Event("load-ha-entity-picker"))
      );
    await defineLater(page, "ha-entity-picker");
    await openGallery(page);
    await openDashboard(page, "Hallway overview");
    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();

    await page.getByRole("button", { name: "Show an entity" }).click();
    await expect(page.locator("ha-entity-picker")).toHaveCount(1);
    await expect(picker(page)).toHaveCount(0);
    await loadPicker();
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(picker(page)).toBeFocused();
    await expect(undo(page)).toBeDisabled();

    await toggle(page, "value").click();

    await expect(editor(page, "value")).toHaveValue(template);
    await expect(undo(page)).toBeDisabled();
  });

  test("fits a phone and works with the keyboard: de", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/?lang=de");
    await page
      .locator(".dashboard-card", { hasText: "Hallway overview" })
      .locator(".dashboard-card-open")
      .click();
    await page.getByRole("tab", { name: "Elemente" }).click();
    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
    await page.getByRole("tab", { name: "Eigenschaften" }).click();

    await page.getByRole("button", { name: "Entität anzeigen" }).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.type("kitchen_power");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("button", { name: "Entität", exact: true })
    ).toHaveText("sensor.kitchen_power");
    await page.keyboard.press("Tab");
    await expect(toggle(page, "value")).toBeFocused();
    for (const name of ["Nachkommastellen", "Einheit"]) {
      await page.keyboard.press("Tab");
      await expect(setting(page, name)).toBeFocused();
    }
    await page.keyboard.type("Ei");
    for (const name of ["Eigene Einheit", "Davor", "Danach"]) {
      await page.keyboard.press("Tab");
      await expect(setting(page, name)).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Stattdessen Text schreiben" })
    ).toBeFocused();

    const isCutOff = await page
      .locator("ods-inspector .properties")
      .evaluate((panel) => panel.scrollWidth > panel.clientWidth);
    expect(isCutOff).toBe(false);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("textbox", { name: "Text", exact: true })
    ).toBeFocused();
  });
});

const KITCHEN = "sensor.kitchen_temperature";

/** The numbers in the rules of a color or of the visibility. */
const limits = (page: Page) =>
  page.locator("ods-rules-field").getByRole("spinbutton", { name: "Value" });
/** An element on the canvas, where a press does not take the focus from a field. */
const otherElement = (page: Page) =>
  page.locator('.selection[data-item-id="chip"]');
const bindingsOf = async (page: Page) =>
  (await save(page)).dashboard.items[0].bindings as
    Record<string, unknown> | undefined;

test.describe("rules", () => {
  const field = (page: Page, name: string) =>
    page.locator("ods-rules-field").filter({
      has: page.getByRole("button", { name: `: ${name}` }),
    });
  const start = (page: Page, name: string) =>
    page.getByRole("button", { name, exact: true });
  const undo = (page: Page) => page.getByRole("button", { name: "Undo" });

  test("turn a value red above 25 without a template", async ({ page }) => {
    const rule = (is: string, value: number, color: string) => ({
      is,
      value,
      color,
    });
    await page.getByRole("button", { name: "Show an entity" }).click();
    await page.getByRole("option", { name: KITCHEN, exact: true }).click();
    await start(page, "Change with an entity: Color").click();

    await test.step("the entity is there, and a rule needs only its number", async () => {
      await expect(
        field(page, "Color").getByRole("button", {
          name: "is above",
          exact: true,
        })
      ).toBeFocused();
      expect(await bindingsOf(page)).not.toHaveProperty("color");
      await limits(page).fill("25");
      await limits(page).press("Enter");
      expect(await bindingsOf(page)).toMatchObject({
        color: {
          kind: "rules",
          entity: KITCHEN,
          rules: [rule("above", 25, "red")],
        },
      });
    });

    await test.step("a higher limit goes first and keeps the focus", async () => {
      await page.getByRole("button", { name: "Add rule" }).click();
      await limits(page).last().fill("30");
      await limits(page).last().press("Enter");
      await expect(limits(page).first()).toHaveValue("30");
      await expect(limits(page).first()).toBeFocused();
      expect(await bindingsOf(page)).toMatchObject({
        color: {
          rules: [rule("above", 30, "yellow"), rule("above", 25, "red")],
        },
      });
    });

    await test.step("the normal color can change, and a rule can go", async () => {
      await page
        .locator('ods-expression-field [data-value-field="color"]')
        .click();
      await page.getByRole("button", { name: "Blue", exact: true }).click();
      await page.getByRole("button", { name: "Remove rule 1" }).click();
      await expect(
        page.getByRole("button", { name: "Add rule" })
      ).toBeFocused();
      expect((await save(page)).dashboard.items[0]).toMatchObject({
        primitive: { color: "blue" },
        bindings: { color: { rules: [rule("above", 25, "red")] } },
      });
      await undo(page).click();
      await expect(limits(page)).toHaveCount(2);
    });

    await test.step("an unfinished rule belongs to its entity", async () => {
      const add = page.getByRole("button", { name: "Add rule" });
      await add.click();
      await field(page, "Color")
        .getByRole("button", { name: "Entity" })
        .click();
      await page.getByRole("option", { name: "sensor.kitchen_power" }).click();
      await expect(limits(page)).toHaveCount(3);
      await undo(page).click();
      await expect(limits(page)).toHaveCount(2);

      await add.click();
      await page.getByRole("button", { name: "Remove rule 1" }).click();
      await page.getByRole("button", { name: "Remove rule 1" }).click();
      await expect(limits(page)).toHaveValue("");
      expect(await bindingsOf(page)).not.toHaveProperty("color");
      await undo(page).click();
      await undo(page).click();
      await expect(limits(page)).toHaveCount(2);
    });

    await test.step("the last rule takes the entity with it", async () => {
      await page.getByRole("button", { name: "Remove rule 1" }).click();
      await page.getByRole("button", { name: "Remove rule 1" }).click();
      await expect(start(page, "Change with an entity: Color")).toBeFocused();
      expect(await bindingsOf(page)).not.toHaveProperty("color");
    });
  });

  test("a number that is typed counts when something else is clicked", async ({
    page,
  }) => {
    await start(page, "Change with an entity: Color").click();
    await page.getByRole("option", { name: KITCHEN, exact: true }).click();
    await limits(page).fill("25");
    await otherElement(page).click();

    await expect(limits(page)).toHaveCount(0);
    expect(await bindingsOf(page)).toHaveProperty("color");

    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
    await page.locator('[data-field="x"]').fill("77");
    await otherElement(page).click();
    await expect(page.locator('[data-field="x"]')).not.toHaveValue("77");
    expect((await save(page)).dashboard.items[0]).toMatchObject({
      primitive: { x: 77 },
    });
  });

  test("show an element only in one state", async ({ page }) => {
    const rules = field(page, "Visible");
    const word = rules.getByLabel("Value", { exact: true });
    await start(page, "Show only when …: Visible").click();
    await page.getByRole("option", { name: "climate.hall" }).click();

    await expect(word).toHaveAttribute("data-entity", "climate.hall");
    await expect(rules.getByText("The rule counts once")).toBeVisible();
    // A word is never above anything.
    await expect(
      rules.getByRole("button", { name: "is above", exact: true })
    ).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();

    await word.fill("heat");
    await rules.getByRole("button", { name: "is not", exact: true }).click();
    expect(await bindingsOf(page)).toEqual({
      visible: {
        kind: "condition",
        entity: "climate.hall",
        when: { is: "not_equal", value: "heat" },
      },
    });

    await start(page, "Remove rules: Visible").click();
    await expect(page.getByText("Always shown")).toBeVisible();
  });

  test("fit a phone and work with the keyboard: de", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/?lang=de");
    await page
      .locator(".dashboard-card", { hasText: "Hallway overview" })
      .locator(".dashboard-card-open")
      .click();
    await page.getByRole("tab", { name: "Elemente" }).click();
    await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
    await page.getByRole("tab", { name: "Eigenschaften" }).click();
    const rules = page.locator("ods-rules-field").filter({
      has: page.getByRole("button", { name: ": Color" }),
    });
    const button = (name: string) =>
      rules.getByRole("button", { name, exact: true });

    await button("Mit einer Entität ändern: Color").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.type("kitchen_temperature");
    await page.keyboard.press("Enter");
    await expect(button("Entität")).toBeFocused();
    for (const name of ["ist über", "ist unter", "ist", "ist nicht"]) {
      await page.keyboard.press("Tab");
      await expect(button(name)).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await page.keyboard.type("25");
    for (const name of ["Farbe der Regel", "Regel 1 entfernen"]) {
      await page.keyboard.press("Tab");
      await expect(button(name)).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(button("ist über").last()).toBeFocused();

    const isCutOff = await page
      .locator("ods-inspector .properties")
      .evaluate((panel) => panel.scrollWidth > panel.clientWidth);
    expect(isCutOff).toBe(false);
    const names = await rules
      .locator(".segmented button")
      .evaluateAll(
        (buttons) =>
          buttons.filter((one) => one.scrollWidth > one.clientWidth).length
      );
    expect(names).toBe(0);
  });
});

/** Pastes a copy of the reading whose fields depend on an entity, as the YAML can say. */
const pasteWithBindings = async (page: Page, bindings: object) => {
  await page.keyboard.press("Control+c");
  await page.evaluate((ruled) => {
    const key = "opendisplay_studio.clipboard";
    const data = JSON.parse(localStorage.getItem(key) ?? "");
    data.items[0].bindings = ruled;
    localStorage.setItem(key, JSON.stringify(data));
  }, bindings);
  await openGallery(page);
  await openDashboard(page, "Hallway overview");
  await page.locator(".layer-row").filter({ hasText: "Reading" }).click();
  await page.keyboard.press("Control+v");
};

test("a color and a visibility with rules say so, and go back one by one", async ({
  page,
}) => {
  const bindings = {
    color: {
      kind: "rules",
      entity: KITCHEN,
      // The second never counts. It is for the user to say so, not for the editor.
      rules: [
        { is: "above", value: 20, color: "yellow" },
        { is: "above", value: 25, color: "red" },
      ],
    },
    visible: {
      kind: "condition",
      entity: KITCHEN,
      when: { is: "not_equal", value: "off" },
    },
  };
  await pasteWithBindings(page, bindings);

  await expect(
    page.getByText("Only shown in some states of Kitchen temperature")
  ).toBeVisible();
  await expect(limits(page)).toHaveCount(2);
  await expect(limits(page).last()).toHaveValue("25");
  const { items } = (await save(page)).dashboard;
  expect(items).toContainEqual(expect.objectContaining({ bindings }));

  await page.getByRole("button", { name: "Remove rules: Visible" }).click();
  await expect(page.getByText("Always shown")).toBeVisible();
  await toggle(page, "color").click();
  await expect(editor(page, "color")).toHaveValue(
    `{{ 'yellow' if is_number(states('${KITCHEN}')) and ` +
      `states('${KITCHEN}') | float > 20 else ` +
      `'red' if is_number(states('${KITCHEN}')) and ` +
      `states('${KITCHEN}') | float > 25 else 'black' }}`
  );
  await expect(
    page.getByRole("button", { name: "Remove rules: Color" })
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("button", { name: "Remove rules: Visible" })
  ).toBeVisible();
});

test("rules stay when a template with them would be too long, which is said", async ({
  page,
}) => {
  const value = "\\".repeat(255);
  const rules = Array.from({ length: 4 }, () => ({
    is: "equal",
    value,
    color: "red",
  }));
  await pasteWithBindings(page, {
    color: { kind: "rules", entity: KITCHEN, rules },
  });

  await toggle(page, "color").click();

  await expect(
    page.getByText(
      "This is too long for an expression, so nothing has changed."
    )
  ).toBeVisible();
  await expect(editor(page, "color")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Remove rules: Color" })
  ).toBeVisible();
});
