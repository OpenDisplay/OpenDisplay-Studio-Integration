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
import { emit, type OdsEvent } from "./events";
import type { OdsEntityChoice } from "./ods-entity-choice";
import type { OdsValueField } from "./ods-value-field";
import {
  comparisonsFor,
  conditionOf,
  newRuleRow,
  nextRuleColor,
  rowsOf,
  storedRules,
  usualComparison,
  withColor,
  withComparison,
  withRow,
  withValue,
  type ComparisonKind,
  type EntityState,
  type RuleRow,
} from "./rule-rows";
import { sameValue } from "./section-defaults";
import { shortText } from "./stored-limits";
import { strings } from "./strings";
import { baseStyles, settingsStyles } from "./studio-styles";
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

const comparisonField = (options: ComparisonKind[]): PrimitiveField => ({
  key: "is",
  label: strings.entityRules.comparison,
  shape: "enum",
  section: "appearance",
  options,
  optionLabels: strings.entityRules.comparisons,
});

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

const labelOf = ({ label }: HaFormSchema): string => label;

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
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr)) 28px;
        align-items: center;
        gap: 6px;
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
      .remove {
        display: grid;
        place-items: center;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--studio-muted);
      }
      .remove:hover:not(:disabled) {
        background: var(--studio-accent-soft);
        color: var(--studio-text);
      }
      .field-help {
        margin: 6px 0 0;
      }
      .rules .field-help {
        margin: 0;
      }
      .text-button {
        justify-self: start;
        min-height: 24px;
        text-align: start;
      }
      .toggle {
        margin-top: 6px;
      }
      button:disabled {
        opacity: 0.55;
        cursor: default;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property() public itemId = "";
  @property() public fieldKey = "";
  @property() public label = "";
  /** The color with rules; without one the rule is about whether the element is shown. */
  @property({ attribute: false }) public color?: PrimitiveField;
  /** The color without a rule that fits. */
  @property({ attribute: false }) public normalColor: unknown;
  @property() public palette: PaletteId = "bw";
  @property({ attribute: false }) public binding?:
    RulesBinding | ConditionBinding;
  /** An entity to start with, if the element shows one already. */
  @property() public suggestedEntity = "";
  @property({ type: Boolean }) public disabled = false;

  @state() private rows: RuleRow[] = [];
  /** The entity of rules that are not stored yet; empty before it is picked. */
  @state() private newEntity?: string;

  @query("ods-entity-choice") private choice?: OdsEntityChoice;
  @query(".toggle") private toggleButton!: HTMLElement;
  /** What had the focus in a row that is about to move, which takes it away. */
  private focused?: Element | null;

  protected willUpdate(changed: PropertyValues<this>): void {
    this.focused = this.shadowRoot?.activeElement;
    const isOther = changed.has("itemId") || changed.has("fieldKey");
    const isStored = sameValue(
      storedRules(rowsOf(this.binding)),
      storedRules(this.rows)
    );
    if (isOther || this.binding) this.newEntity = undefined;
    if (isOther || (changed.has("binding") && !isStored)) {
      this.rows = rowsOf(this.binding);
    }
  }

  protected updated(): void {
    const { focused } = this;
    this.focused = undefined;
    if (!focused?.isConnected || this.shadowRoot?.activeElement) return;
    this.focusOn(focused);
  }

  private get isOpen(): boolean {
    return this.binding !== undefined || this.newEntity !== undefined;
  }

  private get entity(): string {
    return this.binding?.entity ?? this.newEntity ?? "";
  }

  private stateOf(entity: string): EntityState | undefined {
    return this.hass?.states?.[entity];
  }

  // --- focus --------------------------------------------------------------------------------

  private focusOn(element: Element): void {
    if (element.localName === "ods-value-field") {
      void (element as OdsValueField).focusControl();
    } else if (element instanceof HTMLElement) {
      element.focus();
    }
  }

  private async focusRow({ id }: RuleRow): Promise<void> {
    await this.updateComplete;
    const row = this.renderRoot.querySelector(`[data-rule="${id}"]`);
    if (row?.firstElementChild) this.focusOn(row.firstElementChild);
  }

  // --- changes ------------------------------------------------------------------------------

  private bindingWith(entity: string): Binding | null {
    const rules = storedRules(this.rows);
    if (rules.length === 0) return null;
    return this.color
      ? { kind: "rules", entity, rules }
      : { kind: "condition", entity, when: conditionOf(rules[0]) };
  }

  /** Reports what there is to store, if that is something else than before. */
  private store(entity = this.entity): void {
    const binding = this.bindingWith(entity);
    if (sameValue(binding, this.binding)) return;
    emit(this, "binding-change", { key: this.fieldKey, binding });
  }

  private newRow(entity: string): RuleRow {
    const { color, normalColor, palette, rows } = this;
    return newRuleRow(rows, {
      is: usualComparison(this.stateOf(entity)),
      color: color ? nextRuleColor(palette, normalColor, rows) : null,
    });
  }

  /** Opens the list as well if there is no entity to start with. */
  private async start(): Promise<void> {
    this.newEntity = this.suggestedEntity;
    this.rows = [];
    if (this.newEntity) return this.add();
    await this.updateComplete;
    await this.choice?.open();
  }

  /** Takes the field back to its normal color, or to always shown. */
  private stop(): void {
    this.newEntity = undefined;
    this.rows = [];
    this.store();
  }

  private onEntityPick(event: OdsEvent<"entity-pick">): void {
    event.stopPropagation();
    const { entity } = event.detail;
    if (this.binding) {
      this.store(entity);
      return;
    }
    this.newEntity = entity;
    this.rows = [];
    this.rows = [this.newRow(entity)];
  }

  /** One row at a time: a rule without a value has to get one first. */
  private async add(): Promise<void> {
    const waiting = this.rows.find(({ stored }) => !stored);
    const row = waiting ?? this.newRow(this.entity);
    if (!waiting) this.rows = [...this.rows, row];
    await this.focusRow(row);
  }

  private async removeRow({ id }: RuleRow): Promise<void> {
    const rows = this.rows.filter((row) => row.id !== id);
    if (rows.length === 0) {
      this.stop();
      this.toggleButton.focus();
      return;
    }
    this.rows = rows;
    this.store();
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(".add")?.focus();
  }

  private change(changed: RuleRow): void {
    this.rows = withRow(this.rows, changed);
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
    } else if (key === "value") {
      this.change(withValue(row, value));
    } else {
      this.change(withColor(row, value as string | null));
    }
  }

  /** A list that is emptied has no value, which is the word for an empty state. */
  private onWordChange(
    row: RuleRow,
    event: CustomEvent<{ value: Record<string, unknown> }>
  ): void {
    event.stopPropagation();
    const word = String(event.detail.value.value ?? "");
    this.change(withValue(row, shortText(word, MAX_STATE_LENGTH)));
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
        .field=${field}
        .value=${values[field.key]}
        .palette=${this.palette}
        .disabled=${this.disabled}
        @primitive-field-change=${(event: OdsEvent<"primitive-field-change">) =>
          this.onRowChange(row, event)}
      ></ods-value-field>
    `;
  }

  /** With a new list for each entity, none drops a word that another one does not have. */
  private renderWord(row: RuleRow): TemplateResult {
    const { entity } = this;
    return html`
      <div class="whole word">
        ${keyed(
          entity,
          html`
            <ha-form
              .hass=${this.hass}
              .data=${{ entity, value: row.draft.value }}
              .schema=${[wordSchema()]}
              .computeLabel=${labelOf}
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
    const { attributes } = this.stateOf(this.entity) ?? {};
    const field = limitField(attributes?.unit_of_measurement);
    return this.renderField(row, field, "limit");
  }

  private renderColor(
    row: RuleRow,
    color: PrimitiveField,
    number: number
  ): TemplateResult {
    const text = strings.entityRules;
    const field = { ...color, key: "color", label: text.ruleColor };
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
  private renderHint({ draft }: RuleRow): TemplateResult | typeof nothing {
    const text = strings.entityRules;
    if (draft.value !== undefined && draft.value !== "") return nothing;
    return html`
      <p class="field-help">
        ${draft.value === undefined ? text.unfinished : text.emptyState}
      </p>
    `;
  }

  private renderRow(row: RuleRow, index: number): TemplateResult {
    const { color } = this;
    const options = comparisonsFor(this.stateOf(this.entity), row.draft.is);
    return html`
      <div
        class="rule ${color ? "" : "condition"}"
        role="group"
        aria-label=${strings.entityRules.rule(index + 1)}
        data-rule=${row.id}
      >
        ${this.renderField(row, comparisonField(options), "whole")}
        ${this.renderValue(row)}
        ${color ? this.renderColor(row, color, index + 1) : nothing}
        ${this.renderHint(row)}
      </div>
    `;
  }

  private renderAdd(): TemplateResult | typeof nothing {
    if (!this.color || this.rows.length === 0) return nothing;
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
        class="text-button add"
        .disabled=${this.disabled || this.rows.length >= MAX_COLOR_RULES}
        @click=${this.add}
      >
        ${text.add}
      </button>
    `;
  }

  private renderRules(): TemplateResult {
    return html`
      ${
        this.color
          ? html`
              <p class="field-help">${strings.entityRules.normalColor}</p>
            `
          : nothing
      }
      <div class="rules">
        <ods-entity-choice
          .hass=${this.hass}
          .itemId=${this.itemId}
          .value=${this.entity}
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
    const { isOpen } = this;
    const text = strings.entityRules;
    const start = this.color ? text.startColor : text.startVisible;
    const stop = this.binding ? text.remove : strings.common.cancel;
    const name = isOpen ? stop : start;
    return html`
      <button
        type="button"
        class="text-button toggle"
        aria-label=${text.named(name, this.label)}
        .disabled=${this.disabled}
        @click=${isOpen ? this.stop : this.start}
      >
        ${name}
      </button>
    `;
  }

  protected render(): TemplateResult {
    return html`
      ${this.isOpen ? this.renderRules() : nothing} ${this.renderToggle()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-rules-field": OdsRulesField;
  }
}
