import { NO_STATES } from "./entity-rules";
import { colorHex, PALETTE_COLORS } from "./palettes";
import type {
  Binding,
  ColorRule,
  Comparison,
  HomeAssistant,
  PaletteId,
} from "./types";

export type ComparisonKind = Comparison["is"];

/** A rule while it is edited. It has no value before one is typed or chosen. */
interface RuleDraft {
  is: ComparisonKind;
  value?: number | string;
  color: string | null;
}

/** A row of the editor. What is stored stays until the draft is a whole rule again. */
export interface RuleRow {
  id: number;
  draft: RuleDraft;
  stored?: ColorRule;
}

export type EntityState = NonNullable<HomeAssistant["states"]>[string];

/** The order in which they are offered. */
const COMPARISONS: ComparisonKind[] = ["above", "below", "equal", "not_equal"];
/** The colors a new rule is given, in the order they are tried: those that stand out. */
const RULE_COLORS = ["red", "yellow", "blue", "green", "orange", "black"];

const hasLimit = (is: ComparisonKind): is is "above" | "below" =>
  is === "above" || is === "below";

const isNumber = (text: string): boolean =>
  text.trim() !== "" && Number.isFinite(Number(text));

const comparisonOf = ({ is, value }: RuleDraft): Comparison | undefined => {
  if (hasLimit(is)) {
    return typeof value === "number" ? { is, value } : undefined;
  }
  return typeof value === "string" ? { is, value } : undefined;
};

const ruleOf = (draft: RuleDraft): ColorRule | undefined => {
  const comparison = comparisonOf(draft);
  return comparison && { ...comparison, color: draft.color };
};

let lastId = 0;
const newId = (): number => (lastId += 1);

const colorRulesOf = (binding: Binding | undefined): ColorRule[] => {
  switch (binding?.kind) {
    case "rules":
      return binding.rules;
    case "condition":
      return [{ ...binding.when, color: null }];
    default:
      return [];
  }
};

/** The rows for what is stored, in that order. The condition of a visibility is one row. */
export const rowsOf = (binding: Binding | undefined): RuleRow[] =>
  colorRulesOf(binding).map((rule) => ({
    id: newId(),
    draft: rule,
    stored: rule,
  }));

export const storedRules = (rows: RuleRow[]): ColorRule[] =>
  rows.flatMap(({ stored }) => stored ?? []);

/** What decides whether an element is shown, from its only row. */
export const conditionOf = ({ is, value }: ColorRule): Comparison =>
  // Taken apart for its color, a rule is still one of the comparisons.
  ({ is, value }) as Comparison;

const isWord = ({ state, attributes }: EntityState): boolean =>
  !NO_STATES.includes(state) &&
  !isNumber(state) &&
  !attributes?.unit_of_measurement;

/** What the state of an entity can be compared with. `current` is always among them. */
export const comparisonsFor = (
  entity: EntityState | undefined,
  current: ComparisonKind
): ComparisonKind[] =>
  entity && isWord(entity)
    ? COMPARISONS.filter((is) => !hasLimit(is) || is === current)
    : COMPARISONS;

/** The comparison that a first rule starts with. */
export const usualComparison = (
  entity: EntityState | undefined
): ComparisonKind => (entity && isWord(entity) ? "equal" : "above");

/** A color for one more rule that differs from the normal one and those of the others. */
export const nextRuleColor = (
  palette: PaletteId,
  normal: unknown,
  rows: RuleRow[]
): string => {
  const available = PALETTE_COLORS[palette];
  const used = [normal, ...rows.map(({ draft }) => draft.color)].map((color) =>
    typeof color === "string" ? colorHex(color, palette) : undefined
  );
  const isFresh = (color: string): boolean =>
    available.includes(color) && !used.includes(colorHex(color, palette));
  return [...RULE_COLORS, ...available].find(isFresh) ?? available[0];
};

/** One more row, which compares as the last one does. */
export const newRuleRow = (
  rows: RuleRow[],
  { is, color }: { is: ComparisonKind; color: string | null }
): RuleRow => ({
  id: newId(),
  draft: { is: rows.at(-1)?.draft.is ?? is, color },
});

/** The value for another kind of comparison, if there is one that means the same. */
const convertedValue = (
  value: RuleDraft["value"],
  is: ComparisonKind
): RuleDraft["value"] => {
  if (value === undefined) return undefined;
  if (!hasLimit(is)) return String(value);
  return isNumber(String(value)) ? Number(value) : undefined;
};

export const withComparison = (row: RuleRow, is: ComparisonKind): RuleRow => {
  const value = row.draft.value ?? row.stored?.value;
  return {
    ...row,
    draft: { ...row.draft, is, value: convertedValue(value, is) },
  };
};

/** An emptied number has no value, so that the rule stays as it was. */
export const withValue = (row: RuleRow, value: unknown): RuleRow =>
  typeof value === "number" || typeof value === "string"
    ? { ...row, draft: { ...row.draft, value } }
    : row;

export const withColor = (row: RuleRow, color: string | null): RuleRow => ({
  ...row,
  draft: { ...row.draft, color },
});

/**
 * Orders the limits around a row so that each rule can fit: "above" from the highest down and
 * "below" from the lowest up. It stops at a rule that compares in another way, because a
 * state can fit both.
 */
const withSortedLimits = (rows: RuleRow[], index: number): RuleRow[] => {
  const is = rows[index].stored?.is;
  if (is === undefined || !hasLimit(is)) return rows;
  const isOther = (row: RuleRow): boolean => row.stored?.is !== is;
  const start = rows.findLastIndex((row, at) => at < index && isOther(row)) + 1;
  const next = rows.findIndex((row, at) => at > index && isOther(row));
  const end = next < 0 ? rows.length : next;
  const direction = is === "above" ? -1 : 1;
  const limitOf = ({ stored }: RuleRow): number => Number(stored?.value);
  return [
    ...rows.slice(0, start),
    ...rows
      .slice(start, end)
      .toSorted((a, b) => direction * (limitOf(a) - limitOf(b))),
    ...rows.slice(end),
  ];
};

/** Puts a changed row back, and in order if its limit is another one now. */
export const withRow = (rows: RuleRow[], changed: RuleRow): RuleRow[] => {
  const index = rows.findIndex(({ id }) => id === changed.id);
  if (index < 0) return rows;
  const { stored: before } = rows[index];
  const stored = ruleOf(changed.draft) ?? before;
  const next = rows.with(index, { ...changed, stored });
  const isSame = stored?.is === before?.is && stored?.value === before?.value;
  return isSame ? next : withSortedLimits(next, index);
};
