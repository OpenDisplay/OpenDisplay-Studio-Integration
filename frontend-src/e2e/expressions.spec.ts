import { expect, test, type Locator, type Page } from "@playwright/test";
import { defineLater, lastCall, openDashboard, openGallery } from "./helpers";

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
      const late = await page.locator("ha-entity-picker").elementHandle();
      await page.locator(".layer-row", { hasText: "Reading" }).focus();
      await page.keyboard.press("Control+d");
      await expect(page.locator(".layer-row.active")).not.toContainText(
        "Reading"
      );
      await late?.evaluate((element) =>
        element.dispatchEvent(
          new CustomEvent("value-changed", {
            detail: { value: "sensor.kitchen_power" },
          })
        )
      );
      await expect(picker(page)).toHaveText("sensor.kitchen_temperature");
      await undo(page).click();
      await page.locator(".layer-row", { hasText: "Reading" }).click();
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
      rules: [{ is: "above", value: 25, color: "red" }],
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
  await expect(
    page.getByText("Depends on Kitchen temperature. If no rule fits")
  ).toBeVisible();
  const { items } = (await save(page)).dashboard;
  expect(items).toContainEqual(expect.objectContaining({ bindings }));

  await page.getByRole("button", { name: "Remove rules: Visible" }).click();
  await expect(page.getByText("Always shown")).toBeVisible();
  await toggle(page, "color").click();
  await expect(editor(page, "color")).toHaveValue(
    `{{ 'red' if is_number(states('${KITCHEN}')) and ` +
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
