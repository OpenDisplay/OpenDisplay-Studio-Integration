import { describe, expect, it } from "vitest";
import {
  entityTemplate,
  entityValue,
  entityValueFields,
  isEntityBinding,
  withEntityValue,
} from "./entity-value";
import type { EntityBinding } from "./types";

const kitchen: EntityBinding = {
  kind: "entity",
  entity: "sensor.kitchen",
  decimals: "auto",
  unit: "auto",
  before: "",
  after: "",
};

const shown = (binding: EntityBinding): Record<string, unknown> =>
  Object.fromEntries(
    entityValueFields(binding).map(({ field, value }) => [field.key, value])
  );

describe("the value of an entity in a text", () => {
  it("starts with the state as reported, and another entity keeps the settings", () => {
    expect(entityValue("sensor.kitchen")).toEqual(kitchen);

    const chosen = { ...kitchen, decimals: 1, before: "Kitchen: " } as const;
    expect(entityValue("sensor.bath", chosen)).toEqual({
      ...chosen,
      entity: "sensor.bath",
    });
  });

  it("stores decimals as a number, and the texts with their spaces", () => {
    expect(withEntityValue(kitchen, "decimals", "0").decimals).toBe(0);
    const rounded: EntityBinding = { ...kitchen, decimals: 2 };
    expect(withEntityValue(rounded, "decimals", "auto").decimals).toBe("auto");
    expect(withEntityValue(kitchen, "before", "In: ").before).toBe("In: ");
    expect(withEntityValue(kitchen, "after", " !").after).toBe(" !");
  });

  it("starts an own unit from that of the entity, and asks for it only then", () => {
    expect(shown(kitchen)).toEqual({
      decimals: "auto",
      unit: "auto",
      before: "",
      after: "",
    });

    const own = withEntityValue(kitchen, "unit", "own", "°C");
    expect(own.unit).toEqual({ text: "°C" });
    expect(shown(own)).toMatchObject({ unit: "own", ownUnit: "°C" });

    const typed = withEntityValue(own, "ownUnit", "degrees");
    expect(typed.unit).toEqual({ text: "degrees" });
    expect(withEntityValue(typed, "unit", "own", "°C")).toEqual(typed);
    expect(withEntityValue(typed, "unit", "none").unit).toBe("none");
  });

  it("takes no more of a reported unit than can be stored", () => {
    const own = (unit: string) => withEntityValue(kitchen, "unit", "own", unit);

    expect(own("🙂".repeat(101)).unit).toEqual({ text: "🙂".repeat(100) });
    expect(own("\0K").unit).toEqual({ text: "K" });
  });

  it("asks for a text with a line break in a field that keeps it", () => {
    const shapes = entityValueFields({ ...kitchen, before: "In:\n" }).map(
      ({ field }) => field.shape
    );

    expect(shapes).toEqual(["enum", "enum", "text", "string"]);
  });

  it("is known only in the form that this version stores", () => {
    const own = { ...kitchen, unit: { text: "K" }, decimals: 2 };

    expect([kitchen, own].every(isEntityBinding)).toBe(true);
    for (const other of [
      { ...kitchen, kind: "rules" },
      { ...kitchen, format: "short" },
      { ...kitchen, unit: null },
      { kind: "entity", entity: "sensor.kitchen" },
      null,
    ]) {
      expect(isEntityBinding(other)).toBe(false);
    }
  });
});

describe("the template that starts from an entity", () => {
  it.each<[string, Partial<EntityBinding>, string]>([
    [
      "its unit",
      { before: "Kitchen: ", after: " now" },
      "Kitchen: {{ states('sensor.kitchen', rounded=False, with_unit=True) }} now",
    ],
    ["no unit", { unit: "none" }, "{{ states('sensor.kitchen') }}"],
    [
      "an own unit",
      { unit: { text: "deg" }, after: "!" },
      "{{ states('sensor.kitchen') }} deg!",
    ],
    [
      "a brace, which must not start a template of its own",
      { unit: "none", before: "{{ it's " },
      String.raw`{{ '\x7b\x7b it\'s ' }}{{ states('sensor.kitchen') }}`,
    ],
  ])("has %s", (_name, settings, template) => {
    expect(entityTemplate({ ...kitchen, ...settings })).toBe(template);
  });
});
