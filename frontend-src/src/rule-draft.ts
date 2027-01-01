import { isSameRule, moveOf, storableRule, targetOf } from "./display-rules";
import {
  canShow,
  chosenLabel,
  hasUsual,
  nameOf,
  scheduleOf,
  usesList,
  type Choice,
} from "./display-schedules";
import { endOf, isSameEnd, storedEnd, type RuleEnd } from "./rule-end";
import { triggersFailure } from "./rule-triggers";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import type { OdsEventMap } from "./events";
import type {
  Dashboard,
  DisplayRule,
  Move,
  RuleTarget,
  ScheduledDisplay,
  StoredRule,
  UsualDashboard,
} from "./types";

/**
 * What the user changed of a rule and did not store yet. Everything else is as the backend tells
 * it, so what somebody else changes there meanwhile is kept. These are pure functions.
 */

/** What can be changed of a rule, as the user types it. */
export interface RuleInput extends Pick<
  DisplayRule,
  "name" | "show" | "triggers" | "urgent"
> {
  end: RuleEnd;
}

type EditedKey = keyof RuleInput;

interface Edit<Value> {
  value: Value;
  /** What the rule had when the user began to change this. */
  before: Value;
}

type Edits = { [Key in EditedKey]?: Edit<RuleInput[Key]> };
type Befores = { [Key in EditedKey]?: { before: RuleInput[Key] } };

export interface RuleDraft extends Edits {
  /** The end that was typed last, also if that is the stored one again. */
  typed?: RuleEnd;
  /** The end that a step in the list took away. `value` is there if it was typed. */
  hiddenEnd?: { before: RuleEnd; value?: RuleEnd };
}

const KEYS: EditedKey[] = ["triggers", "show", "end", "urgent", "name"];

const inputOf = (rule: DisplayRule): RuleInput => {
  const { name, show, triggers, urgent } = rule;
  return { name, show, triggers, urgent, end: endOf(rule) };
};

const isSameInput = <Key extends EditedKey>(
  key: Key,
  one: RuleInput[Key],
  other: RuleInput[Key]
): boolean => {
  const isSame: {
    [Each in EditedKey]?: (
      one: RuleInput[Each],
      other: RuleInput[Each]
    ) => boolean;
  } = { end: isSameEnd };
  return isSame[key]?.(one, other) ?? sortedJson(one) === sortedJson(other);
};

/**
 * What was typed or chosen. A value that is as before again is no change, except while a save
 * may have stored another one.
 */
export const withEdit = <Key extends EditedKey>(
  draft: RuleDraft,
  told: DisplayRule,
  key: Key,
  value: RuleInput[Key],
  mayBeStored = false
): RuleDraft => {
  const { [key]: edit, ...others } = draft;
  const stored = inputOf(told)[key];
  if (!mayBeStored && isSameInput(key, value, stored)) return others;
  return { ...others, [key]: { value, before: edit?.before ?? stored } };
};

/** The same for an end, which also keeps what was typed for the kinds not chosen now. */
export const withEnd = (
  draft: RuleDraft,
  told: DisplayRule,
  end: RuleEnd,
  mayBeStored = false
): RuleDraft => ({
  ...withEdit(draft, told, "end", end, mayBeStored),
  typed: end,
});

const isStep = (told: DisplayRule, { show }: RuleDraft): boolean =>
  moveOf({ show: show ? show.value : told.show }) !== undefined;

/**
 * The same for what it shows. A step in the list has no end. What is taken away then is no edit,
 * but one that was typed comes back with a dashboard.
 */
export const withShow = (
  draft: RuleDraft,
  told: DisplayRule,
  show: RuleTarget,
  mayBeStored = false
): RuleDraft => {
  const { hiddenEnd, ...others } = draft;
  const hidden = isStep(told, draft) ? hiddenEnd : undefined;
  const changed = withEdit(others, told, "show", show, mayBeStored);
  if (moveOf({ show })) {
    const { end, ...withoutEnd } = changed;
    const before = inputOf(told).end;
    return { ...withoutEnd, hiddenEnd: end ?? hidden ?? { before } };
  }
  if (!hidden?.value) return changed;
  const end = { value: hidden.value, before: hidden.before };
  return withEdit({ ...changed, end }, told, "end", end.value, mayBeStored);
};

/** The same changes, but of the rule as it is now. */
export const rebased = (draft: RuleDraft, told: DisplayRule): RuleDraft => {
  const { name, show, triggers, end, hiddenEnd, urgent } = draft;
  const before = inputOf(told);
  return {
    ...draft,
    ...(name && { name: { ...name, before: before.name } }),
    ...(show && { show: { ...show, before: before.show } }),
    ...(triggers && { triggers: { ...triggers, before: before.triggers } }),
    ...(end && { end: { ...end, before: before.end } }),
    ...(hiddenEnd && { hiddenEnd: { ...hiddenEnd, before: before.end } }),
    ...(urgent && { urgent: { ...urgent, before: before.urgent } }),
  };
};

/** The end of a rule as it is typed now. Only a rule that shows a dashboard can have one. */
export const typedEnd = (
  told: DisplayRule,
  { show, end, typed }: RuleDraft
): RuleEnd | undefined => {
  const shown = shownBy({ ...told, show: show ? show.value : told.show });
  if (shown === undefined) return undefined;
  return end ? end.value : endOf(told, typed);
};

const isIncomplete = (told: DisplayRule, draft: RuleDraft): boolean => {
  const end = typedEnd(told, draft);
  return end !== undefined && storedEnd(end) === undefined;
};

export const hasEnd = ({ forMinutes, until }: DisplayRule): boolean =>
  forMinutes !== null || until !== null;

/** Whether somebody else made it a rule that cannot have the end that the user typed. */
export const isEndLost = (told: DisplayRule, draft: RuleDraft): boolean =>
  draft.end !== undefined && typedEnd(told, draft) === undefined;

/** Whether the user chose an end, and not that the rule stays. */
const hasChosenEnd = ({ typed }: RuleDraft): boolean =>
  typed !== undefined && typed.kind !== "stays";

/** The rule as it is stored if the user saves now. An end that is incomplete does not count. */
export const editedRule = (
  told: DisplayRule,
  draft: RuleDraft
): DisplayRule => {
  const { name, show, triggers, urgent } = draft;
  const end = typedEnd(told, draft);
  const shown = show ? show.value : told.show;
  const edited = {
    ...told,
    ...(end && storedEnd(end)),
    ...(isStep(told, draft) && { forMinutes: null, until: null }),
    name: name ? name.value.trim() : told.name,
    show: shown,
    triggers: triggers ? triggers.value : told.triggers,
  };
  // One with an end is always shown at once, so who chose that does not see this setting.
  const isUrgencyKept = !urgent || (hasEnd(edited) && hasChosenEnd(draft));
  return storableRule({
    ...edited,
    urgent: isUrgencyKept ? told.urgent : urgent.value,
  });
};

/** Whether “at once” was chosen for a rule that somebody else gave an end meanwhile. */
export const hasEndAnyway = (told: DisplayRule, draft: RuleDraft): boolean => {
  const edited = editedRule(told, draft);
  return hasEnd(edited) && edited.urgent !== told.urgent;
};

const hasNews = (told: DisplayRule, draft: RuleDraft): boolean =>
  !isSameRule(told, editedRule(told, draft));

export const isEdited = (told: DisplayRule, draft: RuleDraft): boolean =>
  isIncomplete(told, draft) || isEndLost(told, draft) || hasNews(told, draft);

/** What is wrong with what starts it. Those that are stored already are not checked again. */
export const startFailure = (told: DisplayRule, draft: RuleDraft): string => {
  const isStored = !draft.triggers && told.triggers.length > 0;
  return isStored ? "" : triggersFailure(editedRule(told, draft).triggers);
};

/** Whether everything is there that a rule needs. */
export const isComplete = (told: DisplayRule, draft: RuleDraft): boolean =>
  !isIncomplete(told, draft) &&
  !startFailure(told, draft) &&
  editedRule(told, draft).name !== "";

/** Whether there is something to store. An end that is lost is not. */
export const canStore = (told: DisplayRule, draft: RuleDraft): boolean =>
  isComplete(told, draft) && hasNews(told, draft);

/** What somebody else changed meanwhile, and saving would replace. */
export const replacedKeys = (
  told: DisplayRule,
  draft: RuleDraft
): EditedKey[] => {
  const end = draft.end ?? draft.hiddenEnd;
  const edits: Befores = { ...draft, end };
  const stored = inputOf(told);
  const edited = inputOf(editedRule(told, draft));
  const isReplaced = <Key extends EditedKey>(key: Key): boolean => {
    const edit = edits[key];
    if (!edit || isSameInput(key, edit.before, stored[key])) return false;
    return !isSameInput(key, edited[key], stored[key]);
  };
  return KEYS.filter(isReplaced);
};

export const replacesChange = (told: DisplayRule, draft: RuleDraft): boolean =>
  replacedKeys(told, draft).length > 0;

/** What the backend refuses about the dashboard of a rule, and not about the whole rule. */
const DASHBOARD_REFUSALS = new Set([
  "dashboard_broken",
  "dashboard_draft",
  "dashboard_unknown",
  "display_size",
  "display_unavailable",
  "no_normal_dashboard",
]);

export const isAboutDashboard = (code: string | undefined): boolean =>
  code !== undefined && DASHBOARD_REFUSALS.has(code);

/** What a rule shows: a dashboard, `null` for the usual one, or nothing if it moves a list. */
export const shownBy = (rule: { show: unknown }): string | null | undefined =>
  targetOf(rule).dashboardId;

const STATES: Partial<Record<string, UsualDashboard["state"]>> = {
  dashboard_unknown: "deleted",
  dashboard_draft: "draft",
  dashboard_broken: "broken",
  display_size: "other_size",
};

/** A dashboard that cannot be chosen, but is, with what is wrong with it as far as known. */
const chosenChoice = (
  id: string,
  problem: string | undefined,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): Choice<RuleTarget> => {
  const known = dashboards.find((dashboard) => dashboard.id === id);
  const isDraft = known !== undefined && known.status !== "ready";
  const state = STATES[problem ?? ""] ?? (isDraft ? "draft" : "ready");
  const name =
    nameOf(id, display, dashboards) ?? strings.displays.rules.runningDashboard;
  return {
    value: { dashboardId: id },
    label: chosenLabel({ id, name, state }),
  };
};

/**
 * A rule that is not stored yet. The usual dashboard is shown anyway, so it has another, if
 * nothing else is wanted. It has no name, because a suggested one is nothing that the user typed.
 */
export const newRule = (
  id: string,
  display: ScheduledDisplay,
  dashboards: Dashboard[],
  { show, trigger }: OdsEventMap["rule-add"] = {}
): DisplayRule => {
  // With a list, the usual one is the one whose turn it is.
  const usualId = scheduleOf(display).dashboardId ?? display.dashboard?.id;
  const other = dashboards.find(
    (dashboard) => dashboard.id !== usualId && canShow(display, dashboard)
  );
  return {
    id,
    name: "",
    enabled: true,
    triggers: trigger ? [trigger] : [],
    show: show ?? { dashboardId: other?.id ?? null },
    forMinutes: null,
    until: null,
    urgent: false,
  };
};

/** The changes of a new rule. It has the name of what it shows, until the user writes one. */
export const withSuggestedName = (
  blank: DisplayRule,
  draft: RuleDraft,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): RuleDraft => {
  if (draft.name) return draft;
  const edited = editedRule(blank, draft);
  const move = moveOf(edited);
  const id = shownBy(edited);
  const { usual, moves } = strings.displays.rules.page;
  const known = move ? moves[move] : usual;
  const name = id ? nameOf(id, display, dashboards) : known;
  return withEdit(draft, blank, "name", name ?? "");
};

const MOVES: Move[] = ["next", "previous"];

/**
 * What a rule can show: the usual dashboard, a step in the list if there is one, what it shows
 * already and all that fit.
 */
export const ruleChoices = (
  told: StoredRule & DisplayRule,
  draft: RuleDraft,
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): Array<Choice<RuleTarget>> => {
  const edited = editedRule(told, draft);
  const stored = shownBy(told);
  const chosen = shownBy(edited);
  const fitting = dashboards.filter((dashboard) => canShow(display, dashboard));
  const others = [...new Set([stored, chosen])]
    .filter((id) => typeof id === "string")
    .filter((id) => !fitting.some((dashboard) => dashboard.id === id));
  const isUsualOffered = hasUsual(display) || [stored, chosen].includes(null);
  const { usual, moves } = strings.displays.rules.page;
  const steps = MOVES.filter(
    (move) => usesList(display) || [moveOf(told), moveOf(edited)].includes(move)
  );
  return [
    ...(isUsualOffered ? [{ value: { dashboardId: null }, label: usual }] : []),
    ...steps.map((move) => ({ value: { move }, label: moves[move] })),
    ...others.map((id) =>
      chosenChoice(
        id,
        id === stored ? told.problem : undefined,
        display,
        dashboards
      )
    ),
    ...fitting.map(({ id, name }) => ({
      value: { dashboardId: id },
      label: name,
    })),
  ];
};
