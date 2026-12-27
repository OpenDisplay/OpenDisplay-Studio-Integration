import {
  isChangedAs,
  isUsable,
  ruleFailure,
  ruleName,
  shortWords,
  storableRule,
} from "./display-rules";
import { DisplaySaves, NO_SAVE, type DisplaySave } from "./display-saves";
import { codeFrom, messageFrom } from "./error-message";
import { strings } from "./strings";
import * as api from "./studio-api";
import type { HomeAssistant, RuleChange, ScheduledDisplay } from "./types";

/** What became of the last changes to the rules of a display. */
export interface RuleSave {
  /** Why they were not stored, each with the name of its rule. */
  failures: string[];
  isEnding: boolean;
  isDeleting: (ruleId: string) => boolean;
}

/** Ending what runs is about no rule of its own. */
const END = "";

const subjectOf = (change: RuleChange): string => {
  if (change.type === "end") return END;
  return change.type === "store" ? change.rule.id : change.id;
};

const nameIn = (change: RuleChange): string => {
  if (change.type === "end") return "";
  return change.type === "store" ? ruleName(change.rule) : change.name;
};

const named = (name: string, failure: string): string =>
  name && failure ? strings.displays.rules.about(name, failure) : failure;

/** What Home Assistant says about the triggers that it refused. */
const wordsOf = (error: unknown): string | undefined => {
  if (codeFrom(error) !== "invalid_trigger") return undefined;
  return shortWords(messageFrom(error, ""));
};

/** What a display has of a rule, as text, without what is only told about it. */
const toldOf = (display: ScheduledDisplay, subject: string): string => {
  if (subject === END) return JSON.stringify(display.running);
  const rule = display.rules.find(({ id }) => id === subject);
  if (!rule) return "";
  return JSON.stringify(isUsable(rule) ? storableRule(rule) : rule);
};

const isGone = (display: ScheduledDisplay, subject: string): boolean =>
  subject !== END && !display.rules.some(({ id }) => id === subject);

/**
 * Whether a refusal stays said although the rule is another one now: the news only tell why it
 * was refused, or it is about triggers, and those are still on the page of the rule.
 */
const isExplained = (
  display: ScheduledDisplay,
  subject: string,
  code: string | undefined
): boolean =>
  code === "rule_changed" ||
  code === "invalid_trigger" ||
  (code === "rule_unknown" && isGone(display, subject));

/**
 * The changes of rules that are on their way to the backend. Each rule has its own saves, so
 * that a change of one does not hide what became of another.
 */
export class RuleSaves {
  private readonly saves = new Map<string, DisplaySaves<RuleChange>>();
  private readonly names = new Map<string, string>();
  /** As they were told last. A first change of a rule starts from them. */
  private lastDisplays: ScheduledDisplay[] = [];
  private readonly onChange: () => void;

  public constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  public of(deviceId: string): RuleSave {
    const failures = [...this.saves].map(([subject, saves]) =>
      named(this.names.get(subject) ?? "", saves.of(deviceId).failure)
    );
    return {
      failures: failures.filter(Boolean),
      isEnding: this.saves.get(END)?.of(deviceId).isSaving ?? false,
      isDeleting: (ruleId) =>
        this.saves.get(ruleId)?.valueOnItsWay(deviceId)?.type === "delete",
    };
  }

  /** What became of the last change of one rule, without its name. */
  public ofRule(deviceId: string, ruleId: string): DisplaySave {
    return this.saves.get(ruleId)?.of(deviceId) ?? NO_SAVE;
  }

  /** A display as it is once its changes are stored, so that a switch does not wait. */
  public applyTo(display: ScheduledDisplay): ScheduledDisplay {
    const rules = display.rules.map((rule) => {
      const change = this.saves.get(rule.id)?.valueOnItsWay(display.deviceId);
      if (change?.type !== "turn" || !isUsable(rule)) return rule;
      return { ...rule, enabled: change.enabled };
    });
    return { ...display, rules };
  }

  /** The backend just told how the displays are, so some failures are over. */
  public noteDisplays(displays: ScheduledDisplay[]): void {
    this.lastDisplays = displays;
    for (const [subject, saves] of this.saves) {
      saves.noteDisplays(displays, (display) => {
        const { code } = saves.of(display.deviceId);
        return isExplained(display, subject, code);
      });
    }
  }

  /** For failures that were told elsewhere, or that the user left behind: all, or of one rule. */
  public forgetFailure(deviceId: string, ruleId?: string): void {
    for (const [subject, saves] of this.saves) {
      if (ruleId === undefined || subject === ruleId) {
        saves.forgetFailure(deviceId);
      }
    }
  }

  /** Stores a change. Says why that did not work, in words for any place of the panel. */
  public async send(
    hass: HomeAssistant,
    deviceId: string,
    change: RuleChange
  ): Promise<string> {
    const subject = subjectOf(change);
    const name = nameIn(change);
    this.names.set(subject, name);
    const saves = this.saves.get(subject) ?? this.newSaves(subject);
    return named(name, await saves.send(hass, deviceId, change));
  }

  private newSaves(subject: string): DisplaySaves<RuleChange> {
    const saves = new DisplaySaves<RuleChange>(
      {
        store: api.changeDisplayRules,
        isStored: isChangedAs,
        failureText: ruleFailure,
        wordsOf,
        noAnswerHere: () => strings.displays.noAnswerHere,
        // An old error would contradict a rule that was changed elsewhere.
        told: (display) => toldOf(display, subject),
      },
      this.onChange
    );
    saves.noteDisplays(this.lastDisplays);
    this.saves.set(subject, saves);
    return saves;
  }
}
