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
  const change = (state: string) => watch.update(home({ "sensor.t": state }));
  /** What was asked, each with the way to answer it. */
  let asked: Array<{
    template: string;
    /** Without an answer, the connection was lost. */
    reply: (found?: TemplateAnswer) => Promise<void>;
  }>;
  let told: unknown[];
  let watch: TemplateWatch;
  const follow = (template: string) =>
    watch.follow(
      () =>
        new Promise((resolve, reject) =>
          asked.push({
            template,
            reply: async (found) => {
              if (found) resolve(found);
              else reject(new Error("Connection lost"));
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
    change("1");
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
    vi.advanceTimersByTime(300);
    expect(asked.map(({ template }) => template)).toEqual(["ab", "abc"]);

    await asked[1].reply(answer("new"));
    await asked[0].reply(answer("old"));
    expect(told.at(-1)).toBe("new");

    follow("other");
    expect(told.at(-1)).toBeUndefined();
  });

  it("asks one question at a time, however often its entity changes", async () => {
    follow("a");
    vi.advanceTimersByTime(300);
    await asked[0].reply(answer("1"));
    for (const state of ["2", "3", "4", "5"]) {
      change(state);
      vi.advanceTimersByTime(400);
    }
    expect(asked).toHaveLength(2);
    expect(told.at(-1)).toBe("1");

    await asked[1].reply(answer("3"));
    expect(told.at(-1)).toBe("3");
    vi.advanceTimersByTime(500);
    expect(asked).toHaveLength(3);

    await asked[2].reply(answer("5", { entities: ["sensor.none"] }));
    change("6");
    vi.advanceTimersByTime(60_000);
    expect(asked).toHaveLength(3);
  });

  it("asks again with the next news after a question that failed", async () => {
    follow("a");
    vi.advanceTimersByTime(300);
    await asked[0].reply();
    vi.advanceTimersByTime(60_000);
    expect(asked).toHaveLength(1);

    change("1");
    vi.advanceTimersByTime(500);
    expect(asked).toHaveLength(2);
    await asked[1].reply();
    watch.follow(undefined);
    change("2");
    vi.advanceTimersByTime(60_000);
    expect(asked).toHaveLength(2);
  });

  it("asks every minute for a clock, until nothing is written", async () => {
    follow("a");
    vi.advanceTimersByTime(300);
    await asked[0].reply(answer("10:00", { usesTime: true }));
    vi.advanceTimersByTime(60_001);
    expect(asked).toHaveLength(2);
    await asked[1].reply(answer("10:01", { usesTime: true }));

    watch.follow(undefined);
    vi.advanceTimersByTime(60_001);
    expect(asked).toHaveLength(2);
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
