import { describe, expect, it } from "vitest";
import { readYaml, writeYaml } from "./dashboard-yaml";
import casesFile from "../../tests/fixtures/dashboard_yaml.json?raw";
import { strings } from "./strings";

type Reason = Exclude<keyof typeof strings.yamlFile, "tooManyValues">;

/** The backend reads the YAML of an assistant, and has to read these the same way. */
const CASES = JSON.parse(casesFile) as {
  read: { yaml: string; value: unknown }[];
  refused: { yaml: string; reason: Reason; line?: number }[];
};

/** The dashboard files; a YAML file has a JSON file of the same name beside it. */
const JSON_FILES = import.meta.glob<string>(
  "../../tests/fixtures/dashboard_files/*.json",
  { eager: true, query: "?raw", import: "default" }
);
const YAML_FILES = import.meta.glob<string>(
  "../../tests/fixtures/dashboard_files/*.yaml",
  { eager: true, query: "?raw", import: "default" }
);
const PAIRS = Object.entries(YAML_FILES).map(([path, yaml]) => ({
  name: path.split("/").at(-1),
  yaml,
  content: JSON.parse(JSON_FILES[path.replace(/yaml$/, "json")]) as unknown,
}));

/** Texts that YAML, or one of its versions, could take for something else. */
const TEXTS = [
  ..."on off yes no y n Y N true True null Null ~ = << < | > - ? : * & ! % @".split(
    " "
  ),
  ..."010 0o17 0x1F 0b1 1_000 1:30 1:30:15 1e5 1. .5 +1 -0 .inf -.INF .nan".split(
    " "
  ),
  "",
  " ",
  "2026-12-24",
  "2026-12-24T03:04:05Z",
  "123456789012345678901234567890",
  "0.1000000000000000055511151231257827",
  " leading",
  "trailing ",
  "tab\tinside",
  "\ttab",
  "a: b",
  "a #b",
  "# a",
  "- a",
  "---",
  "...",
  "--- a",
  "%YAML 1.1",
  "!!str a",
  "&a b",
  "*a",
  "[a, b]",
  "{a: b}",
  "'quoted'",
  '"quoted"',
  String.raw`back\slash \n \u0041`,
  "{{ states('sensor.t') | float(0) }}",
  "{% if is_state('sun.sun', 'above_horizon') %}\n  Day\n{% else %}\n  Night\n{% endif %}",
  "one\ntwo",
  "one\ntwo\n",
  "one\n\n\ntwo\n\n",
  "\none",
  "  one\n two",
  "one  \ntwo",
  "one\n  \ntwo",
  "one\n\ttwo",
  "one\n---\ntwo",
  "one\n...\ntwo",
  "one\r\ntwo",
  "one\rtwo",
  "\n",
  "\n\n",
  "\r",
  "Zażółć gęślą jaźń",
  "Küche 🏠 👩‍👩‍👧",
  "日本語 العربية",
  "\u0000\u0007\u001b\u007f\u0085\u009f",
  "a\u00a0b\u2028c\u2029d",
  "\ufeffa\ufeff",
  "\ufffe\uffff",
  "x".repeat(5000),
  `${"word ".repeat(400)}\n${"word ".repeat(400)}end`,
];

const roundTrip = (content: unknown): unknown => readYaml(writeYaml(content));

describe("writeYaml", () => {
  it.each(PAIRS)("writes $name as it is stored", ({ content, yaml }) => {
    expect(writeYaml(content)).toBe(yaml);
  });

  it("keeps the order of the keys and indents lists in what they belong to", () => {
    expect(writeYaml({ b: [{ x: 1, y: null }, []], a: { c: {} } })).toBe(
      "b:\n  - x: 1\n    y: null\n  - []\na:\n  c: {}\n"
    );
  });

  it("writes several lines as they read, and never folds a long one", () => {
    const long = "word ".repeat(100).trim();

    expect(writeYaml({ a: "{% if x %}\n  1\n{% endif %}", b: long })).toBe(
      `a: |-\n  {% if x %}\n    1\n  {% endif %}\nb: ${long}\n`
    );
  });

  it("quotes what a reader of an older YAML would take for something else", () => {
    const texts = ["on", "No", "2026-12-24", "010", "1_000", "1:30", "="];

    for (const text of texts) {
      expect(writeYaml({ [text]: text })).toMatch(/^".+": ".+"\n$/);
    }
  });

  it("shows characters that cannot be seen as escapes", () => {
    expect(writeYaml(["a\u0085b\u2028c\ufeffd\u007f"])).toBe(
      `- "a${String.raw`\x85b\u2028c\ufeffd\x7f`}"\n`
    );
  });

  it("does not shorten a list that is used twice to a reference", () => {
    const shared = [1];

    expect(writeYaml({ a: shared, b: shared })).not.toMatch(/[&*]/);
  });
});

describe("a round trip through YAML", () => {
  it.each(TEXTS)("gives the text %j back", (text) => {
    const content = { [text]: text, list: [text, [text]] };

    expect(roundTrip(content)).toEqual(content);
  });

  it("gives the same after a program changed the ends of the lines", () => {
    const written = writeYaml(TEXTS);

    expect(readYaml(written.replaceAll("\n", "\r\n"))).toEqual(TEXTS);
  });

  it("gives any text of awkward characters back", () => {
    const parts = [..." \t\n\r:#-'\"\\|>&*!%@`{}[],?=~a0\u0085\u2028\ufeffé🏠"];
    let seed = 1;
    const random = (limit: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % limit;
    };
    const texts = Array.from({ length: 4000 }, () =>
      Array.from({ length: random(9) }, () => parts[random(parts.length)]).join(
        ""
      )
    );
    const asKeys = Object.fromEntries(texts.map((text) => [text, 1]));

    expect(roundTrip(texts)).toEqual(texts);
    expect(roundTrip(asKeys)).toEqual(asKeys);
  });

  it("gives numbers and other values back", () => {
    const values = [
      ...[0, -1, 1.5, 0.1, 1e-7, 1e21, 5e-324, 123456789012, 2 ** 53],
      ...[true, false, null, [], {}, [[]], { a: [] }],
    ];

    expect(roundTrip(values)).toEqual(values);
  });
});

describe("readYaml", () => {
  it.each(PAIRS)("reads $name as the JSON file", ({ content, yaml }) => {
    expect(readYaml(yaml)).toEqual(content);
  });

  it.each(CASES.read)("reads $yaml as the backend does", ({ yaml, value }) => {
    expect(readYaml(yaml)).toEqual(value);
  });

  it("keeps a key that JavaScript has a meaning for", () => {
    const read = readYaml("__proto__: {a: 1}\nconstructor: 2");

    expect(JSON.stringify(read)).toBe('{"__proto__":{"a":1},"constructor":2}');
  });

  it.each(CASES.refused)(
    "refuses $yaml as the backend does",
    ({ yaml, reason, line }) => {
      const message = strings.yamlFile[reason];
      const text = typeof message === "string" ? message : message(line ?? 0);

      expect(() => readYaml(yaml)).toThrow(text);
    }
  );

  it("refuses references before they can expand", () => {
    const levels = Array.from(
      { length: 30 },
      (_, level) =>
        `l${level + 1}: &l${level + 1} [${`*l${level}, `.repeat(9)}]`
    );

    expect(() => readYaml(`l0: &l0 x\n${levels.join("\n")}`)).toThrow(
      "YAML reference"
    );
  });

  it.each([
    ["a: 1\nb: 'open\nc: 2\nd: 3\n", 2],
    ['a: 1\n\nb: "open\nc: 2\nd: 3', 3],
    ["a:\n  - 'it''s open\n  - b\n  - c\n", 2],
    ["a: 1\nb: [c, 'open]\nd: 3\ne: 4\n", 2],
    ["a: 'closed'\nb: \"it's open\nc: 2\n", 2],
  ])("names the line where the open quote of %j starts", (yaml, line) => {
    expect(() => readYaml(yaml)).toThrow(`Look at line ${line}.`);
  });

  it.each([
    "a: 1\nb: {{ states('a.b') }}\nc: 2",
    "a: 1\nb: {{ 5 }}\nc: 2",
    "a: 1\nb: {{ states('a.b') | round(1) }} °C\nc: 2",
    "a: 1\nb: {% if is_state('a.b', 'on') %}1{% endif %}\nc: 2",
    "a:\n  - {{ now() }}\nc: 2",
    "a: 1\nb:   {{ x }}",
  ])("says that a template needs quotes for %j", (yaml) => {
    expect(() => readYaml(yaml)).toThrow("Line 2 has a template");
  });

  it("does not blame a template that has quotes", () => {
    const yaml = "a: 1\n5: \"{{ states('a.b') }}\"";

    expect(() => readYaml(yaml)).toThrow("Line 2 has a name that is not text");
    expect(() => readYaml(`a: 1\nb: "c: {{ x }}" d`)).toThrow("Look at line 2");
  });

  it("refuses thousands of levels", () => {
    const deep = [
      (levels: number) => "[".repeat(levels) + "]".repeat(levels),
      (levels: number) => `${"- ".repeat(levels)}x`,
      (levels: number) => `${"? ".repeat(levels)}x`,
      (levels: number) => "{a: ".repeat(levels) + "}".repeat(levels),
    ];

    for (const nested of deep) {
      expect(() => readYaml(nested(5_000))).toThrow("nested too deeply");
    }
  });

  it("refuses a file with too many values before it parses them", () => {
    const wide = `[${"0,".repeat(1_000_000)}]`;

    expect(() => readYaml(wide)).toThrow("too many values");
  });

  it("takes no longer for a mistake because there are many others", () => {
    const mistakes = `[${"@,".repeat(130_000)}]`;
    const start = performance.now();

    expect(() => readYaml(mistakes)).toThrow("Look at line 1");
    // With a copy of the line for each mistake it takes more than twice as long as this.
    expect(performance.now() - start).toBeLessThan(5_000);
  });
});
