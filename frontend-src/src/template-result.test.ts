import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resultText,
  TemplateWatch,
  type TemplateAnswer,
} from "./template-result";
import type { HomeAssistant } from "./types";

const answer = (
  value: unknown,
  { entities = ["sensor.t"], usesTime = false } = {}
): TemplateAnswer => ({
  value,
  dependencies: { entities, domains: [], allStates: false, usesTime },
});
const home = (states: Record<string, string>): HomeAssistant =>
  ({
    states: Object.fromEntries(
      Object.entries(states).map(([id, state]) => [id, { state }])
    ),
  }) as unknown as HomeAssistant;

describe("TemplateWatch", () => {
  /** What was asked, each with the way to answer it. */
  let asked: Array<{
    template: string;
    reply: (found: TemplateAnswer) => Promise<void>;
  }>;
  let told: unknown[];
  let watch: TemplateWatch;
  const follow = (template: string) =>
    watch.follow(
      () =>
        new Promise((resolve) =>
          asked.push({
            template,
            reply: async (found) => {
              resolve(found);
              await vi.advanceTimersByTimeAsync(0);
            },
          })
        )
    );

  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    told = [];
    watch = new TemplateWatch((found) => told.push(found?.value));
    watch.update(home({ "sensor.t": "1", "sensor.other": "1" }));
  });
  afterEach(() => vi.useRealTimers());

  it("asks once after a pause and drops the answer to an older text", async () => {
    follow("a");
    vi.advanceTimersByTime(200);
    follow("ab");
    vi.advanceTimersByTime(200);
    expect(asked).toHaveLength(0);
    vi.advanceTimersByTime(100);
    follow("abc");
    await asked[0].reply(answer("old"));
    expect(told).toEqual([]);

    vi.advanceTimersByTime(300);
    expect(asked.map(({ template }) => template)).toEqual(["ab", "abc"]);
    await asked[1].reply(answer("new"));
    expect(told).toEqual(["new"]);
  });

  it("asks again when an entity that it read changes, also on the way", async () => {
    follow("a");
    vi.advanceTimersByTime(300);
    const now = home({ "sensor.t": "2", "sensor.other": "1" });
    watch.update(now);
    await asked[0].reply(answer("1"));
    vi.advanceTimersByTime(500);
    expect(asked).toHaveLength(2);
    await asked[1].reply(answer("2"));

    const { states } = home({ "sensor.other": "2" });
    watch.update({ ...now, states: { ...now.states, ...states } });
    vi.advanceTimersByTime(60_000);
    expect(asked).toHaveLength(2);
  });

  it("asks every minute for a clock, and nothing more without a template", async () => {
    follow("a");
    vi.advanceTimersByTime(300);
    await asked[0].reply(answer("10:00", { usesTime: true }));
    vi.advanceTimersByTime(60_000);
    expect(asked).toHaveLength(2);

    watch.follow(undefined);
    await asked[1].reply(answer("10:01", { usesTime: true }));
    vi.advanceTimersByTime(60_000);
    expect(asked).toHaveLength(2);
    expect(told).toEqual(["10:00", undefined]);
  });
});

it("writes a result in words", () => {
  const words = (value: unknown, key = "value") =>
    resultText(answer(value), key);

  expect(words("21.5")).toBe("Now: 21.5");
  expect(words([[0, 1]])).toBe("Now: [[0,1]]");
  expect(words(null)).toBe("Now: —");
  expect(words("  ")).toBe("Now: —");
  expect(words(true, "visible")).toBe("Now: shown");
  expect(words(false, "visible")).toBe("Now: hidden");
  expect(words("😀".repeat(201))).toBe(`Now: ${"😀".repeat(200)}…`);
  expect(resultText({ ...answer(1), error: "wrong" }, "value")).toBe("wrong");
});
