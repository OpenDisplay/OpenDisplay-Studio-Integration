import {
  css,
  html,
  LitElement,
  noChange,
  nothing,
  type TemplateResult,
} from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  hasOtherTimes,
  isRunning,
  isSameRule,
  isUsable,
  problemText,
  ruleSentence,
  storableRule,
} from "./display-rules";
import { NO_SAVE, type DisplaySave } from "./display-saves";
import { focusWhenDrawn, inputValue, nameFrom } from "./dom";
import { emit, type OdsEvent } from "./events";
import { choicesHelp } from "./display-schedules";
import { clockOf, serverClockOf, type Clock } from "./moment-text";
import {
  canStore,
  editedRule,
  hasEnd,
  hasEndAnyway,
  hasUsual,
  isAboutDashboard,
  isComplete,
  isEdited,
  isEndLost,
  rebased,
  replacedKeys,
  replacesChange,
  ruleChoices,
  shownBy,
  startFailure,
  typedEnd,
  withEdit,
  withEnd,
  withSuggestedName,
  type RuleDraft,
  type RuleInput,
} from "./rule-draft";
import { endHelp, storedEnd } from "./rule-end";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import { baseStyles, fieldStyles, settingsStyles } from "./studio-styles";
import type {
  Dashboard,
  DisplayRule,
  HomeAssistant,
  PrimitiveField,
  ScheduledDisplay,
  StoredRule,
} from "./types";
import "./ods-rule-end";
import "./ods-settings-page";
import "./ods-trigger-picker";
import "./ods-value-field";

/** Stands for the usual dashboard, which has no ID. A dashboard always has one. */
const USUAL = "";

const isSameStart = (one: DisplayRule, other: DisplayRule): boolean =>
  sortedJson(one.triggers) === sortedJson(other.triggers);

/** Whether something is wrong with what starts a stored rule. */
const isAboutStart = (problem: string | undefined): boolean =>
  problem === "invalid_trigger" || problem === "trigger_missing";

/** The page where one rule of a display is made or edited. */
@customElement("ods-rule-page")
export class OdsRulePage extends LitElement {
  static styles = [
    baseStyles,
    fieldStyles,
    settingsStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .field {
        display: grid;
        gap: 4px;
        min-width: 0;
      }
      .field-label {
        margin: 0;
      }
      .box {
        height: 34px;
      }
      .sentence {
        font-size: 12px;
        line-height: 1.45;
      }
      ha-alert {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];
  /** The page is of one rule and never gets another one. */
  @property({ attribute: false }) public ruleId!: string;
  /** What a new rule begins with. */
  @property({ attribute: false }) public start?: DisplayRule;
  @property({ attribute: false }) public save: DisplaySave = NO_SAVE;

  @state() private draft: RuleDraft = {};
  /** What was given away to be stored last. */
  @state() private sent?: DisplayRule;

  /** Something is typed in the picker that it cannot read, so it is not in `draft`. */
  @state() private isStartUnread = false;

  /** The rule as it was told last. It stays here once it is deleted. */
  private told!: Extract<StoredRule, DisplayRule>;
  private isDeleted = false;
  /** It was never told, so nobody knows it but this page. */
  private isNew = true;
  /** An input method is not done with the name, so nothing may write into the field. */
  private isComposing = false;
  /** What was last told about unsaved input. */
  private wasUnsaved = false;

  @query("ods-settings-page")
  private page!: HTMLElementTagNameMap["ods-settings-page"];

  public focus(): void {
    void focusWhenDrawn(this.page);
  }

  protected willUpdate(): void {
    const told = this.display.rules.find(({ id }) => id === this.ruleId);
    this.isNew = this.isNew && told === undefined && this.start !== undefined;
    this.isDeleted = told === undefined && !this.isNew;
    if (told && isUsable(told)) this.told = told;
    if (this.isNew && this.start) this.told = this.start;
    if (this.isStored && !this.isDone) {
      this.draft = rebased(this.draft, this.told);
      this.sent = undefined;
    }
  }

  protected updated(): void {
    const isUnsaved = this.isStartUnread || isEdited(this.told, this.draft);
    if (isUnsaved !== this.wasUnsaved) {
      this.wasUnsaved = isUnsaved;
      emit(this, "unsaved-input", { part: "rule", isUnsaved });
    }
    if (this.isDone) emit(this, "rule-stored");
  }

  /** Whether the display has a rule with this ID now. */
  private get isKnown(): boolean {
    return !this.isDeleted && !this.isNew;
  }

  /** A save without an answer worked after all if the display has the rule as it was sent. */
  private get isStored(): boolean {
    if (!this.sent || this.save.isSaving || !this.isKnown) return false;
    return isSameRule(this.told, this.sent);
  }

  /** Whether the user wants nothing else than what was stored. */
  private get isDone(): boolean {
    const isAsStored = !isEdited(this.told, this.draft);
    const isTyping = this.isComposing || this.isStartUnread;
    return this.isStored && isAsStored && !isTyping;
  }

  /** Another change of the rule, such as with its switch, can still be on its way. */
  private get isSaving(): boolean {
    return this.sent !== undefined && this.save.isSaving;
  }

  /** What is stored if the user saves now, with what Studio itself suggests. */
  private get filled(): RuleDraft {
    const { told, draft, display, dashboards } = this;
    if (!this.isNew) return draft;
    return withSuggestedName(told, draft, display, dashboards);
  }

  private get edited(): DisplayRule {
    return editedRule(this.told, this.filled);
  }

  private get canSave(): boolean {
    const { told, filled: draft, isKnown } = this;
    if (this.isStartUnread) return false;
    return isKnown ? canStore(told, draft) : isComplete(told, draft);
  }

  private onTriggers(event: OdsEvent<"triggers-change">): void {
    this.change("triggers", event.detail.triggers);
  }

  /** While something is unread, what somebody else changes must not take its place. */
  private onUnread(event: OdsEvent<"triggers-unread">): void {
    this.isStartUnread = event.detail.isUnread;
    this.change("triggers", this.edited.triggers);
  }

  private onDashboard(event: Event): void {
    const value = inputValue(event);
    this.change("show", { dashboardId: value === USUAL ? null : value });
  }

  private onEnd(event: OdsEvent<"rule-end-change">): void {
    const { draft, told, sent } = this;
    this.draft = withEnd(draft, told, event.detail.end, sent !== undefined);
  }

  private onUrgent(event: OdsEvent<"primitive-field-change">): void {
    event.stopPropagation();
    this.change("urgent", Boolean(event.detail.value));
  }

  private onName(event: Event): void {
    const name = nameFrom(event);
    if (name !== undefined) this.change("name", name);
  }

  private onCompositionStart(): void {
    this.isComposing = true;
  }

  private onCompositionEnd(event: Event): void {
    this.isComposing = false;
    this.onName(event);
  }

  private change<Key extends keyof RuleInput>(
    key: Key,
    value: RuleInput[Key]
  ): void {
    const { draft, told, sent } = this;
    const isKept =
      sent !== undefined ||
      (key === "triggers" && this.isStartUnread) ||
      // A typed name stays, also if it is the suggested one or none.
      (key === "name" && this.isNew);
    this.draft = withEdit(draft, told, key, value, isKept);
  }

  /** Enter saves from any field where something is typed. */
  private onKey(event: KeyboardEvent): void {
    const [target] = event.composedPath();
    const isTyped = target instanceof HTMLInputElement;
    if (!isTyped || event.key !== "Enter" || event.isComposing) return;
    // The page can be gone before the key is up, and "Edit" has the focus then.
    event.preventDefault();
    this.store();
  }

  private store(): void {
    if (!this.canSave || this.isSaving) return;
    // The picker can still change its triggers in place.
    this.sent = structuredClone(this.edited);
    // Each has its ID already, so that sending it twice never makes two.
    const basedOn = this.isKnown ? storableRule(this.told) : null;
    emit(this, "rule-change", {
      change: { type: "store", rule: this.sent, basedOn },
    });
  }

  /** Why the dashboard that is chosen now was refused. */
  private get dashboardFailure(): string {
    const { sent, save } = this;
    if (!sent || !isAboutDashboard(save.code)) return "";
    return shownBy(sent) === shownBy(this.edited) ? save.failure : "";
  }

  /** Why what starts the rule now was refused, or what is wrong with it. */
  private startFailure(clock: Clock): string {
    const { sent, save, edited, told, draft } = this;
    if (this.isStartUnread) return strings.displays.rules.page.startUnread;
    const isRefused = sent && save.code === "invalid_trigger";
    if (isRefused && isSameStart(sent, edited)) {
      return strings.displays.rules.page.startRefused(save.words ?? "");
    }
    if (draft.triggers) return startFailure(told, draft);
    return isAboutStart(told.problem) ? problemText(told, clock) : "";
  }

  private get otherFailure(): string {
    const { sent, save } = this;
    if (!sent || !save.failure || isAboutDashboard(save.code)) return "";
    if (save.code === "invalid_trigger") return "";
    const { noAnswer, changedMeanwhile } = strings.displays.rules.page;
    if (save.code === undefined) return noAnswer;
    // Then the page says it at the top, with what to do.
    if (save.code === "rule_unknown" && this.isDeleted) return "";
    return save.code === "rule_changed" ? changedMeanwhile : save.failure;
  }

  private renderAlert(
    type: "error" | "warning",
    text: string,
    id = ""
  ): TemplateResult | typeof nothing {
    if (!text) return nothing;
    return html`
      <ha-alert id=${id || nothing} alert-type=${type}>${text}</ha-alert>
    `;
  }

  private renderHelp(text: string): TemplateResult | typeof nothing {
    if (!text) return nothing;
    return html`
      <p class="field-help">${text}</p>
    `;
  }

  /** What is stored of a field that somebody else changed too. */
  private renderStored(
    key: keyof RuleInput,
    text: string
  ): TemplateResult | typeof nothing {
    const isReplaced = replacedKeys(this.told, this.draft).includes(key);
    const { storedNow } = strings.displays.rules.page;
    return this.renderHelp(isReplaced ? storedNow(text) : "");
  }

  private storedSentence(clock: Clock): string {
    return ruleSentence(this.told, this.display, this.dashboards, clock);
  }

  /** What starts the rule, in the picker of Home Assistant. */
  private renderStart(clock: Clock): TemplateResult {
    const { page } = strings.displays.rules;
    const { told, draft, edited } = this;
    const isReplaced = replacedKeys(told, draft).includes("triggers");
    // Before the user did anything it is no mistake.
    const isUntouched = !draft.triggers && told.triggers.length === 0;
    return html`
      <div class="field" role="group" aria-labelledby="starts">
        <span id="starts" class="field-label">${page.starts}</span>
        ${this.renderHelp(page.startsHelp)}
        <ods-trigger-picker
          .hass=${this.hass}
          .triggers=${edited.triggers}
          .buttons=${this.display.buttons ?? []}
          .disabled=${this.isSaving}
          @triggers-change=${this.onTriggers}
          @triggers-unread=${this.onUnread}
        ></ods-trigger-picker>
        ${this.renderHelp(isUntouched ? page.startMissing : "")}
        ${this.renderHelp(isReplaced ? page.startReplaced : "")}
        ${this.renderAlert("error", this.startFailure(clock))}
      </div>
    `;
  }

  private renderSelect(chosen: string | null): TemplateResult {
    const { told, draft, display, dashboards } = this;
    const isRefused = this.dashboardFailure !== "";
    return html`
      <div class="box ${this.isSaving ? "disabled" : ""}">
        <select
          id="show"
          aria-invalid=${isRefused ? "true" : "false"}
          aria-describedby=${isRefused ? "show-refused" : nothing}
          .disabled=${this.isSaving}
          @change=${this.onDashboard}
        >
          ${ruleChoices(told, draft, display, dashboards).map(
            ({ value, label }) => html`
              <option
                value=${value ?? USUAL}
                .selected=${live(value === chosen)}
              >
                ${label}
              </option>
            `
          )}
        </select>
      </div>
    `;
  }

  private renderTimesHelp(clock: Clock): TemplateResult | typeof nothing {
    const shown = { ...this.display, running: null, rules: [this.edited] };
    const isOther = hasOtherTimes(shown, clock, clockOf(this.hass));
    return this.renderHelp(isOther ? strings.displays.rules.serverTimes : "");
  }

  /** What the rule shows. A step in a list stays as it is, and the sentence says it. */
  private renderShow(clock: Clock): TemplateResult | typeof nothing {
    const { display, dashboards, edited } = this;
    const chosen = shownBy(edited);
    if (chosen === undefined) return nothing;
    return html`
      <div class="field">
        <label class="field-label" for="show">
          ${strings.displays.rules.page.shows}
        </label>
        ${this.renderSelect(chosen)}
        ${this.renderStored("show", this.storedSentence(clock))}
        ${this.renderAlert("error", this.dashboardFailure, "show-refused")}
        ${this.renderHelp(choicesHelp(display, dashboards))}
      </div>
    `;
  }

  private renderEnd(clock: Clock): TemplateResult | typeof nothing {
    const { told, draft, display } = this;
    const end = typedEnd(told, draft);
    if (!end) return nothing;
    const runs = isRunning(display, told.id, clock) ? "this" : "other";
    const help = endHelp(end, this.edited, {
      runs: display.running ? runs : undefined,
      isEdited: draft.end !== undefined && !this.isNew,
      isStartNew: draft.triggers !== undefined || !this.isKnown,
    });
    return html`
      <ods-rule-end
        .end=${end}
        .help=${help}
        .disabled=${this.isSaving}
        @rule-end-change=${this.onEnd}
        @keydown=${this.onKey}
      ></ods-rule-end>
      ${this.renderStored("end", this.storedSentence(clock))}
    `;
  }

  /** The rule in words, once everything in them is known. */
  private renderSentence(clock: Clock): TemplateResult | typeof nothing {
    const { display, dashboards, edited, told, draft } = this;
    const end = typedEnd(told, draft);
    if (end && !storedEnd(end)) return nothing;
    const isStoredShow = shownBy(edited) === shownBy(told);
    const problem = isStoredShow ? told.problem : undefined;
    const rule = { ...edited, problem };
    return html`
      <div class="field">
        <p class="sentence">
          ${ruleSentence(rule, display, dashboards, clock)}
        </p>
        ${this.renderTimesHelp(clock)}
      </div>
    `;
  }

  /** One with an end is always shown at once. */
  private renderUrgent(): TemplateResult | typeof nothing {
    const { told, draft, edited } = this;
    const end = typedEnd(told, draft);
    const isSuperfluous = hasEndAnyway(told, draft);
    const isHidden = end ? end.kind !== "stays" : hasEnd(edited);
    if (isHidden && !isSuperfluous) return nothing;
    const { atOnce, atOnceHelp, hasEndNow } = strings.displays.rules.page;
    const field: PrimitiveField = {
      key: "urgent",
      label: atOnce,
      shape: "boolean",
      section: "layout",
    };
    return html`
      <div class="field">
        <ods-value-field
          .field=${field}
          .value=${edited.urgent}
          .disabled=${this.isSaving}
          @primitive-field-change=${this.onUrgent}
        ></ods-value-field>
        ${this.renderHelp(isSuperfluous ? hasEndNow : atOnceHelp)}
        ${this.renderAlert("warning", edited.urgent ? this.batteryWarning : "")}
      </div>
    `;
  }

  private get batteryWarning(): string {
    const { onBattery, maybeOnBattery } = strings.displays.rules.page;
    const { power } = this.display;
    if (power === "external") return "";
    return power === "battery" ? onBattery : maybeOnBattery;
  }

  private renderName(): TemplateResult {
    const { page } = strings.displays.rules;
    const name = this.filled.name?.value ?? this.told.name;
    const isMissing = name.trim() === "";
    return html`
      <div class="field">
        <label class="field-label" for="name">${page.name}</label>
        <div class="box ${this.isSaving ? "disabled" : ""}">
          <input
            id="name"
            autocomplete="off"
            aria-invalid=${isMissing ? "true" : "false"}
            aria-describedby=${isMissing ? "name-missing" : nothing}
            .value=${this.isComposing ? noChange : live(name)}
            .readOnly=${this.isSaving}
            @input=${this.onName}
            @compositionstart=${this.onCompositionStart}
            @compositionend=${this.onCompositionEnd}
            @keydown=${this.onKey}
          />
        </div>
        ${this.renderStored("name", this.told.name)}
        ${this.renderAlert(
          "error",
          isMissing ? page.nameMissing : "",
          "name-missing"
        )}
      </div>
    `;
  }

  /** What happened to the rule somewhere else while it is edited here. */
  private renderNews(): TemplateResult | typeof nothing {
    const { told, draft } = this;
    const { changed, deleted, endLost } = strings.displays.rules.page;
    if (this.isDeleted) return this.renderAlert("warning", deleted);
    if (this.isNew && !hasUsual(this.display)) {
      const { no_normal_dashboard: noUsual } = strings.displays.rules.failures;
      return this.renderAlert("warning", noUsual);
    }
    if (isEndLost(told, draft)) return this.renderAlert("warning", endLost);
    const isRefused = this.save.code === "rule_changed";
    const isReplacing =
      !isRefused && (replacesChange(told, draft) || hasEndAnyway(told, draft));
    return this.renderAlert("warning", isReplacing ? changed : "");
  }

  protected render(): TemplateResult {
    const { page } = strings.displays.rules;
    const clock = serverClockOf(this.hass);
    return html`
      <ods-settings-page
        .back=${page.back(this.display.name)}
        .heading=${this.start ? page.titleNew : page.title}
        .saveLabel=${this.isDeleted ? page.saveAsNew : strings.common.save}
        .canSave=${this.canSave}
        .isSaving=${this.isSaving}
        @page-save=${this.store}
      >
        ${this.renderNews()} ${this.renderStart(clock)}
        ${this.renderShow(clock)} ${this.renderEnd(clock)}
        ${this.renderUrgent()} ${this.renderSentence(clock)}
        ${this.renderName()} ${this.renderAlert("error", this.otherFailure)}
      </ods-settings-page>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-rule-page": OdsRulePage;
  }
}
