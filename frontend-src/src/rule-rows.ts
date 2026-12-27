import { limitFrom, NO_STATES } from "./entity-rules";
import {
  isColorCode,
  PALETTE_COLORS,
  storedColor,
  unusedColor,
} from "./palettes";
import type {
  ColorRule,
  Comparison,
  ConditionBinding,
  HomeAssistant,
  PaletteId,
  RulesBinding,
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

/** The rules of a field while they are edited, with the entity that all of them are about. */
export interface RuleSession {
  /** Empty before one is picked. */
  entity: string;
  rows: RuleRow[];
}

type EntityState = NonNullable<HomeAssistant["states"]>[string];

/** The order in which they are offered. */
const COMPARISONS: ComparisonKind[] = ["above", "below", "equal", "not_equal"];
/** The colors a new rule is given, in the order they are tried: those that stand out. */
const RULE_COLORS = ["red", "yellow", "blue", "green", "orange", "black"];

const hasLimit = (is: ComparisonKind): is is "above" | "below" =>
  is === "above" || is === "below";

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

/** The rows for what is stored, in that order. The condition of a visibility is one row. */
export const sessionOf = (
  binding: RulesBinding | ConditionBinding | undefined
): RuleSession | undefined => {
  if (!binding) return undefined;
  const rules: ColorRule[] =
    binding.kind === "rules"
      ? binding.rules
      : [{ ...binding.when, color: null }];
  const rows = rules.map((rule) => ({
    id: newId(),
    draft: rule,
    stored: rule,
  }));
  return { entity: binding.entity, rows };
};

export const storedRules = (rows: RuleRow[]): ColorRule[] =>
  rows.flatMap(({ stored }) => stored ?? []);

/** What to store for the whole rules, or `null` if there is none. */
export const bindingOf = (
  { entity, rows }: RuleSession,
  kind: "rules" | "condition"
): RulesBinding | ConditionBinding | null => {
  const rules = storedRules(rows);
  const when = rules.map(comparisonOf).at(0);
  if (!when) return null;
  return kind === "rules" ? { kind, entity, rules } : { kind, entity, when };
};

/** Whether the states of an entity are words, also one without a state now. */
const hasWords = ({ state, attributes }: EntityState): boolean => {
  const options: unknown = attributes?.options;
  if (Array.isArray(options)) {
    return options.every((option) => limitFrom(option) === undefined);
  }
  const isWord = !NO_STATES.includes(state) && limitFrom(state) === undefined;
  return isWord && !attributes?.unit_of_measurement;
};

/** What the state of an entity can be compared with. `current` is always among them. */
export const comparisonsFor = (
  entity: EntityState | undefined,
  current?: ComparisonKind
): ComparisonKind[] =>
  entity && hasWords(entity)
    ? COMPARISONS.filter((is) => !hasLimit(is) || is === current)
    : COMPARISONS;

/** A color for one more rule that differs from the normal one and those of the others. */
export const nextRuleColor = (
  palette: PaletteId,
  normal: unknown,
  rows: RuleRow[]
): string => {
  const used = rows.map(({ draft }) => draft.color);
  return unusedColor(palette, RULE_COLORS, [normal, ...used]);
};

export const withDraft = (
  row: RuleRow,
  change: Partial<RuleDraft>
): RuleRow => ({ ...row, draft: { ...row.draft, ...change } });

/** Whether no palette has it, so that it is not a color of the display before either. */
const isFree = (color: string): boolean =>
  isColorCode(color) && storedColor(color) === color;

/** The rows with colors that the display has. What is stored is changed with the display. */
export const withPalette = (
  rows: RuleRow[],
  palette: PaletteId,
  normal: unknown
): RuleRow[] =>
  rows.map((row) => {
    const { value, color } = row.draft;
    const isKept =
      color === null ||
      isFree(color) ||
      PALETTE_COLORS[palette].includes(color);
    return value !== undefined || isKept || color === "accent"
      ? row
      : withDraft(row, { color: nextRuleColor(palette, normal, rows) });
  });

/** It keeps the value if there is one for the other comparison that means the same. */
export const withComparison = (row: RuleRow, is: ComparisonKind): RuleRow => {
  const value = row.draft.value ?? row.stored?.value;
  const word = value === undefined ? undefined : String(value);
  const converted = hasLimit(is) ? limitFrom(value) : word;
  return withDraft(row, { is, value: converted });
};

/** The rows for another entity. A new one that could never fit compares with a word. */
export const withEntity = (
  rows: RuleRow[],
  entity: EntityState | undefined
): RuleRow[] =>
  rows.map((row) =>
    row.stored || comparisonsFor(entity).includes(row.draft.is)
      ? row
      : withComparison(row, "equal")
  );

/** The rows with one more, which compares as the last one does if the entity can. */
export const withNewRow = (
  rows: RuleRow[],
  entity: EntityState | undefined,
  color: string | null
): RuleRow[] => {
  const is = rows.at(-1)?.draft.is ?? "above";
  return withEntity([...rows, { id: newId(), draft: { is, color } }], entity);
};

/**
 * How much of what a limit fits another one fits: "above" from the highest down and "below"
 * from the lowest up, as the rules have to be so that each can count.
 */
const reachOf = ({ stored }: RuleRow): number =>
  stored?.is === "above" ? -Number(stored.value) : Number(stored?.value);

/**
 * Puts a row whose limit is new among those next to it that compare in the same way. No other
 * rule is passed, because a state can fit both. Only a rule that could never count, because
 * one before it always fits first, goes directly before that one.
 */
const withLimitInOrder = (rows: RuleRow[], row: RuleRow): RuleRow[] => {
  const is = row.stored?.is;
  if (is === undefined || !hasLimit(is)) return rows;
  const isOther = (one: RuleRow): boolean => one.stored?.is !== is;
  const index = rows.indexOf(row);
  const start = rows.findLastIndex((one, at) => at < index && isOther(one)) + 1;
  const next = rows.findIndex((one, at) => at > index && isOther(one));
  const end = next < 0 ? rows.length : next;
  const sorted = [
    ...rows.slice(0, start),
    ...rows.slice(start, end).toSorted((a, b) => reachOf(a) - reachOf(b)),
    ...rows.slice(end),
  ];
  const covering = sorted
    .slice(0, sorted.indexOf(row))
    .find((one) => !isOther(one) && reachOf(one) >= reachOf(row));
  if (!covering || reachOf(covering) === reachOf(row)) return sorted;
  const others = sorted.filter((one) => one !== row);
  return others.toSpliced(others.indexOf(covering), 0, row);
};

/** Puts a changed row back, and in order if its limit is another one now. */
export const withRow = (rows: RuleRow[], changed: RuleRow): RuleRow[] => {
  const index = rows.findIndex(({ id }) => id === changed.id);
  if (index < 0) return rows;
  const { stored: before } = rows[index];
  const row = { ...changed, stored: ruleOf(changed.draft) ?? before };
  const next = rows.with(index, row);
  const isSame =
    row.stored?.is === before?.is && row.stored?.value === before?.value;
  return isSame ? next : withLimitInOrder(next, row);
};
