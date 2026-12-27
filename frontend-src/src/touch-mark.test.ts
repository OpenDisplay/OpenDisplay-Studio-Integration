import { describe, expect, it } from "vitest";
import { pasteRefusal, refusalText } from "./automatic-children";
import { dashboardWith, primitiveDefinitions, textItem } from "./test-support";
import { cleanTouchName, firstTouchName } from "./touch-mark";

describe("the name of a touch area", () => {
  it("is that of its element, unless that has another meaning", () => {
    const named = (name: string) => firstTouchName({ ...textItem(), name });

    expect(named("Lamp")).toBe("Lamp");
    expect(named("x".repeat(60))).toBe("x".repeat(50));
    expect(named("Swipe_Left")).toBe("Touch area");
  });

  it("has nothing in it that the backend refuses", () => {
    expect(cleanTouchName(" Living\u00a0room\u200b\u00ad ")).toBe(
      "Living room"
    );
    // The joiner in the middle makes one emoji out of several.
    expect(cleanTouchName("👩‍🍳")).toBe("👩‍🍳");
    expect(cleanTouchName("💡".repeat(51))).toBe("💡".repeat(50));
  });
});

it("a dashboard takes no copies that bring the 51st touch area", () => {
  const areas = Array.from({ length: 49 }, (_, index) => ({
    ...textItem(`text-${index}`),
    touch: { name: "Next" },
  }));
  const dashboard = dashboardWith(areas);
  const refusalOf = (count: number) =>
    pasteRefusal(
      dashboard,
      areas.slice(0, count),
      undefined,
      primitiveDefinitions
    );

  expect(refusalOf(1)).toBeUndefined();
  const refusal = refusalOf(2);
  expect(refusal && refusalText(refusal)).toBe(
    "A dashboard can have at most 50 touch areas."
  );
});
