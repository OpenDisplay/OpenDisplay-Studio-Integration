import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import {
  MAX_COLOR_RULES,
  MAX_LIMIT,
  MAX_STATE_LENGTH,
  NO_STATES,
} from "./entity-rules";
import { choice } from "./entity-value";
import { emit, type OdsEvent } from "./events";
import type { OdsEntityChoice } from "./ods-entity-choice";
import type { Shade } from "./shades";
import type { OdsValueField } from "./ods-value-field";
import {
  bindingOf,
  comparisonsFor,
  nextRuleColor,
  sessionOf,
  withDraft,
  withComparison,
  withEntity,
  withNewRow,
  withPalette,
  withRow,
  type ComparisonKind,
  type RuleRow,
  type RuleSession,
} from "./rule-rows";
import { sameValue } from "./section-defaults";
import { shortText } from "./stored-limits";
import { strings } from "./strings";
import { baseStyles, fieldListStyles, settingsStyles } from "./studio-styles";
import type {
  Binding,
  ConditionBinding,
  HaFormSchema,
  HomeAssistant,
  PaletteId,
  PrimitiveField,
  RulesBinding,
} from "./types";
import "./ods-entity-choice";
import "./ods-value-field";

const limitField = (unit: unknown): PrimitiveField => ({
  key: "value",
  label: strings.entityRules.value,
  shape: "number",
  section: "appearance",
  decimal: true,
  min: -MAX_LIMIT,
  max: MAX_LIMIT,
  unit: typeof unit === "string" ? unit : undefined,
});

/** Home Assistant's own list, with the names it has for the states of the entity. */
const wordSchema = (): HaFormSchema => ({
  name: "value",
  label: strings.entityRules.value,
  // No rule ever fits these.
  selector: { state: { hide_states: NO_STATES } },
  context: { filter_entity: "entity" },
});

/**
 * Lets a color, or whether an element is shown, depend on an entity: which one, and a row for
 * each rule. Nothing is stored before the first rule has a value. It reports
 * `binding-change`; its owner changes the item.
 */
@customElement("ods-rules-field")
export class OdsRulesField extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    fieldListStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .rules {
        display: grid;
        gap: 8px;
        margin-top: 6px;
        padding: 8px;
        border: 1px solid var(--studio-border);
        border-radius: 8px;
      }
      .rule {
        padding-top: 8px;
        border-top: 1px solid var(--studio-border);
      }
      .whole,
      .rule.condition > *,
      .rule > .field-help {
        grid-column: 1 / -1;
      }
      .word + .color {
        grid-column: span 2;
      }
      .field-help {
        margin: 6px 0 0;
      }
      .rules .field-help {
        margin: 0;
      }
      .toggle {
        min-height: 24px;
        margin-top: 6px;
        text-align: start;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property() public itemId = "";
  /** The color with rules, or the visibility. */
  @property({ attribute: false }) public field!: PrimitiveField;
  /** The color without a rule that fits. */
  @property({ attribute: false }) public normalColor: unknown;
  @property() public palette: PaletteId = "bw";
  @property({ attribute: false }) public binding?:
    RulesBinding | ConditionBinding;
  /** An entity to start with, if the element shows one already. */
  @property() public suggestedEntity = "";
  /** Whether a color of any code can be picked. */
  @property({ type: Boolean }) public anyColor = false;
  @property({ attribute: false }) public shades: Shade[] = [];
  @property({ type: Boolean }) public disabled = false;

  /** What is edited, stored or not; nothing while the field has no rules. */
  @state() private session?: RuleSession;

  @query("ods-entity-choice") private choice?: OdsEntityChoice;
  /** What had the focus in a row that is about to move, which takes it away. */
  private focused?: Element | null;

  protected willUpdate(changed: PropertyValues<this>): void {
    this.focused = this.shadowRoot?.activeElement;
    const isStored = sameValue(this.edited, this.binding);
    if (changed.has("itemId") || (changed.has("binding") && !isStored)) {
      this.session = sessionOf(this.binding);
    }
    if (changed.has("palette") && this.session) {
      const { rows } = this.session;
      this.setRows(withPalette(rows, this.palette, this.normalColor));
    }
  }

  protected updated(): void {
    const { focused } = this;
    this.focused = undefined;
    if (!focused?.isConnected || this.shadowRoot?.activeElement) return;
    this.focusOn(focused);
  }

  private get isColor(): boolean {
    return this.field.shape === "color";
  }

  private get rows(): RuleRow[] {
    return this.session?.rows ?? [];
  }

  private setRows(rows: RuleRow[]): void {
    if (this.session) this.session = { ...this.session, rows };
  }

  /** What there is to store. */
  private get edited(): Binding | null {
    if (!this.session) return null;
    return bindingOf(this.session, this.isColor ? "rules" : "condition");
  }

  /** What Home Assistant knows of the entity. */
  private get entityState() {
    return this.hass?.states?.[this.session?.entity ?? ""];
  }

  // --- focus --------------------------------------------------------------------------------

  private focusOn(element: Element): void {
    if (element.localName === "ods-value-field") {
      void (element as OdsValueField).focusControl();
    } else if (element instanceof HTMLElement) {
      element.focus();
    }
  }

  // --- changes ------------------------------------------------------------------------------

  private store(): void {
    const binding = this.edited;
    if (sameValue(binding, this.binding)) return;
    emit(this, "binding-change", { key: this.field.key, binding });
  }

  /** Opens the list as well if there is no entity to start with. */
  private async start(): Promise<void> {
    this.session = { entity: this.suggestedEntity, rows: [] };
    if (this.suggestedEntity) return this.add();
    await this.updateComplete;
    await this.choice?.open();
  }

  /** Takes the field back to its normal color, or to always shown. */
  private stop(): void {
    this.session = undefined;
    this.store();
  }

  /** The rules stay, also the unfinished ones. Without any, there is one to fill in. */
  private onEntityPick(event: OdsEvent<"entity-pick">): void {
    event.stopPropagation();
    this.session = { entity: event.detail.entity, rows: this.rows };
    this.setRows(withEntity(this.rows, this.entityState));
    if (this.rows.length === 0) this.addRow();
    this.store();
  }

  private addRow(): void {
    const { isColor, normalColor, palette, rows } = this;
    const color = isColor ? nextRuleColor(palette, normalColor, rows) : null;
    this.setRows(withNewRow(rows, this.entityState, color));
  }

  /** One row at a time: a rule without a value has to get one first. */
  private async add(): Promise<void> {
    const isUnfinished = ({ stored }: RuleRow): boolean => !stored;
    if (!this.rows.some(isUnfinished)) this.addRow();
    await this.updateComplete;
    const id = this.rows.find(isUnfinished)?.id;
    const row = this.renderRoot.querySelector(`[data-rule="${id}"]`);
    if (row?.firstElementChild) this.focusOn(row.firstElementChild);
  }

  private async removeRow({ id }: RuleRow): Promise<void> {
    const rows = this.rows.filter((row) => row.id !== id);
    if (rows.length === 0) this.session = undefined;
    this.setRows(rows);
    this.store();
    await this.updateComplete;
    const next = rows.length === 0 ? ".toggle" : ".add";
    this.renderRoot.querySelector<HTMLElement>(next)?.focus();
  }

  private change(changed: RuleRow): void {
    this.setRows(withRow(this.rows, changed));
    this.store();
  }

  private onRowChange(
    row: RuleRow,
    event: OdsEvent<"primitive-field-change">
  ): void {
    event.stopPropagation();
    const { key, value } = event.detail;
    if (key === "is") {
      this.change(withComparison(row, value as ComparisonKind));
    } else if (value !== undefined) {
      // An emptied number is none, and the field shows the last one again.
      this.change(withDraft(row, { [key]: value }));
    }
  }

  /** A list that is emptied has no value, which is the word for an empty state. */
  private onWordChange(
    row: RuleRow,
    event: CustomEvent<{ value: Record<string, unknown> }>
  ): void {
    event.stopPropagation();
    const word = String(event.detail.value.value ?? "");
    this.change(withDraft(row, { value: shortText(word, MAX_STATE_LENGTH) }));
  }

  // --- rows ---------------------------------------------------------------------------------

  private renderField(
    row: RuleRow,
    field: PrimitiveField,
    className: string
  ): TemplateResult {
    const values: Record<string, unknown> = { ...row.draft };
    return html`
      <ods-value-field
        class=${className}
        compact
        .hass=${this.hass}
        .field=${field}
        .value=${values[field.key]}
        .palette=${this.palette}
        .anyColor=${this.anyColor}
        .shades=${this.shades}
        .disabled=${this.disabled}
        @primitive-field-change=${(event: OdsEvent<"primitive-field-change">) =>
          this.onRowChange(row, event)}
      ></ods-value-field>
    `;
  }

  /** With a new list for each entity, none drops a word that another one does not have. */
  private renderWord(row: RuleRow): TemplateResult {
    const { entity } = this.session ?? {};
    return html`
      <div class="whole word">
        ${keyed(
          entity,
          html`
            <ha-form
              .hass=${this.hass}
              .data=${{ entity, value: row.draft.value }}
              .schema=${[wordSchema()]}
              .computeLabel=${(entry: { label: string }) => entry.label}
              .disabled=${this.disabled}
              @value-changed=${(
                event: CustomEvent<{ value: Record<string, unknown> }>
              ) => this.onWordChange(row, event)}
            ></ha-form>
          `
        )}
      </div>
    `;
  }

  private renderValue(row: RuleRow): TemplateResult {
    const { is } = row.draft;
    if (is === "equal" || is === "not_equal") return this.renderWord(row);
    const unit = this.entityState?.attributes?.unit_of_measurement;
    const field = limitField(unit);
    return this.renderField(row, field, "limit");
  }

  private renderColor(row: RuleRow, number: number): TemplateResult {
    const text = strings.entityRules;
    const field = { ...this.field, key: "color", label: text.ruleColor };
    const label = text.removeRule(number);
    return html`
      ${this.renderField(row, field, "color")}
      <button
        type="button"
        class="remove"
        title=${label}
        aria-label=${label}
        .disabled=${this.disabled}
        @click=${() => this.removeRow(row)}
      >
        <ha-icon icon="mdi:close"></ha-icon>
      </button>
    `;
  }

  /** What to know about a rule without a value, or with the word for an empty state. */
  private renderHint({
    draft,
    stored,
  }: RuleRow): TemplateResult | typeof nothing {
    const text = strings.entityRules;
    if (draft.value !== undefined && draft.value !== "") return nothing;
    const unfinished = stored ? text.replacing : text.unfinished;
    return html`
      <p class="field-help">
        ${draft.value === undefined ? unfinished : text.emptyState}
      </p>
    `;
  }

  private renderRow(row: RuleRow, index: number): TemplateResult {
    const { isColor } = this;
    const text = strings.entityRules;
    const options = comparisonsFor(this.entityState, row.draft.is);
    const comparison = choice("is", text.comparison, options, text.comparisons);
    return html`
      <div
        class="field-row rule ${isColor ? "" : "condition"}"
        role="group"
        aria-label=${text.rule(index + 1)}
        data-rule=${row.id}
      >
        ${this.renderField(row, comparison, "whole")} ${this.renderValue(row)}
        ${isColor ? this.renderColor(row, index + 1) : nothing}
        ${this.renderHint(row)}
      </div>
    `;
  }

  private renderAdd(): TemplateResult | typeof nothing {
    if (!this.isColor || this.rows.length === 0) return nothing;
    const text = strings.entityRules;
    return html`
      ${
        this.rows.length > 1
          ? html`
              <p class="field-help">${text.order}</p>
            `
          : nothing
      }
      <button
        type="button"
        class="add"
        .disabled=${this.disabled || this.rows.length >= MAX_COLOR_RULES}
        @click=${this.add}
      >
        <ha-icon icon="mdi:plus"></ha-icon>
        ${text.add}
      </button>
    `;
  }

  private renderRules({ entity }: RuleSession): TemplateResult {
    return html`
      ${
        this.isColor
          ? html`
              <p class="field-help">${strings.entityRules.normalColor}</p>
            `
          : nothing
      }
      <div class="rules" role="group" aria-label=${this.field.label}>
        <ods-entity-choice
          .hass=${this.hass}
          .itemId=${this.itemId}
          .value=${entity}
          .disabled=${this.disabled}
          @entity-pick=${this.onEntityPick}
        ></ods-entity-choice>
        ${repeat(
          this.rows,
          ({ id }) => id,
          (row, index) => this.renderRow(row, index)
        )}
        ${this.renderAdd()}
      </div>
    `;
  }

  /** The same button starts and ends it, so that it keeps the focus. */
  private renderToggle(): TemplateResult {
    const text = strings.entityRules;
    const start = this.isColor ? text.startColor : text.startVisible;
    const stop = this.binding ? text.remove : strings.common.cancel;
    const name = this.session ? stop : start;
    return html`
      <button
        type="button"
        class="text-button toggle"
        aria-label=${text.named(name, this.field.label)}
        .disabled=${this.disabled}
        @click=${this.session ? this.stop : this.start}
      >
        ${name}
      </button>
    `;
  }

  protected render(): TemplateResult {
    return html`
      ${this.session ? this.renderRules(this.session) : nothing}
      ${this.renderToggle()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-rules-field": OdsRulesField;
  }
}
