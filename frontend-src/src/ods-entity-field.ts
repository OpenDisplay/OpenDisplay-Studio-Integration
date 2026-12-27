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
import {
  entityValue,
  entityValueFields,
  withEntityValue,
  type EntityValueField,
} from "./entity-value";
import { emit, type OdsEvent } from "./events";
import { openEntityPicker, type EntityPicker } from "./home-assistant-elements";
import { strings } from "./strings";
import { baseStyles, settingsStyles } from "./studio-styles";
import type { EntityBinding, HomeAssistant, PrimitiveField } from "./types";
import "./ods-expression-field";
import "./ods-value-field";

/** The fields that take a whole row; two short choices share one. */
const isWide = ({ shape }: PrimitiveField): boolean => shape !== "enum";

/**
 * A field that can show the value of an entity. Around its slotted control it has the `{}`
 * toggle and the way to an entity; with one, the picker and its settings are shown instead.
 * It reports `binding-change` and `expression-change`; its owner changes the item.
 */
@customElement("ods-entity-field")
export class OdsEntityField extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      ha-entity-picker {
        display: block;
        min-width: 0;
      }
      .field-help {
        margin: 6px 0 0;
      }
      .text-button {
        min-height: 24px;
        margin-top: 6px;
        text-align: start;
      }
      .text-button:disabled {
        opacity: 0.55;
        cursor: default;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property() public itemId = "";
  @property() public fieldKey = "";
  @property() public label = "";
  @property() public expression?: string;
  @property({ attribute: false }) public binding?: EntityBinding;
  @property({ type: Boolean }) public disabled = false;

  /** The picker is shown and no entity is picked yet, so nothing is stored either. */
  @state() private isChoosing = false;
  private focusesText = false;
  @query("ha-entity-picker") private picker?: EntityPicker;

  protected willUpdate(changed: PropertyValues<this>): void {
    const isOther = (["itemId", "expression", "binding"] as const).some((key) =>
      changed.has(key)
    );
    if (isOther) this.isChoosing = false;
  }

  /** The text is there once the owner has changed the item. */
  protected updated(): void {
    const isText = !this.showsEntity && this.expression === undefined;
    if (!this.focusesText || !isText) return;
    this.focusesText = false;
    void this.querySelector("ods-value-field")?.focusControl();
  }

  private get showsEntity(): boolean {
    return this.isChoosing || this.binding !== undefined;
  }

  private change(binding: EntityBinding | null): void {
    emit(this, "binding-change", { key: this.fieldKey, binding });
  }

  /** Opens the list as well: picking an entity is all there is to do now. */
  private async chooseEntity(): Promise<void> {
    this.isChoosing = true;
    await this.updateComplete;
    const { picker } = this;
    if (!picker) return;
    const isWanted = (): boolean =>
      this.isChoosing && picker === this.picker && picker.isConnected;
    await openEntityPicker(picker, isWanted);
  }

  private writeText(): void {
    this.isChoosing = false;
    this.focusesText = true;
    if (this.binding) {
      this.change(null);
    } else if (this.expression !== undefined) {
      emit(this, "expression-change", { key: this.fieldKey, template: null });
    }
  }

  private onEntityPicked(event: CustomEvent<{ value?: string }>): void {
    event.stopPropagation();
    // It reports only when its list has closed, and may belong to another element by then.
    if (event.currentTarget !== this.picker) return;
    const entity = event.detail.value;
    if (entity) this.change(entityValue(entity, this.binding));
  }

  private onSettingChange(event: OdsEvent<"primitive-field-change">): void {
    event.stopPropagation();
    const { binding } = this;
    if (!binding) return;
    const { key, value } = event.detail;
    const { attributes } = this.hass?.states?.[binding.entity] ?? {};
    const unit = String(attributes?.unit_of_measurement ?? "");
    this.change(withEntityValue(binding, key, String(value), unit));
  }

  /** Until an entity is picked, `{}` goes back to the template that is still there. */
  private onExpressionChange(event: Event): void {
    if (!this.isChoosing || this.expression === undefined) return;
    event.stopPropagation();
    this.isChoosing = false;
  }

  /** What is typed to find an entity is no text of the field. */
  private onSearch(event: Event): void {
    event.stopPropagation();
  }

  private renderPicker(): TemplateResult {
    const picker = html`
      <ha-entity-picker
        .hass=${this.hass}
        .value=${this.binding?.entity ?? ""}
        .label=${strings.entityValue.entity}
        .hideClearIcon=${true}
        .disabled=${this.disabled}
        @input=${this.onSearch}
        @value-changed=${this.onEntityPicked}
      ></ha-entity-picker>
    `;
    return html`
      ${keyed(this.itemId, picker)}
    `;
  }

  private renderSetting({ field, value }: EntityValueField): TemplateResult {
    return html`
      <div class="value-field ${isWide(field) ? "wide" : ""}">
        <ods-value-field
          .field=${field}
          .value=${value}
          .disabled=${this.disabled}
          @primitive-field-change=${this.onSettingChange}
        ></ods-value-field>
      </div>
    `;
  }

  private renderSettings(): TemplateResult | typeof nothing {
    if (!this.binding) return nothing;
    return html`
      <div class="value-fields">
        ${entityValueFields(this.binding).map((one) => this.renderSetting(one))}
      </div>
      <p class="field-help">${strings.entityValue.spacesHelp}</p>
    `;
  }

  private renderControl(): TemplateResult {
    return html`
      <ods-expression-field
        .label=${this.label}
        .fieldKey=${this.fieldKey}
        .expression=${this.showsEntity ? undefined : this.expression}
        .disabled=${this.disabled}
        @expression-change=${this.onExpressionChange}
      >
        ${
          this.showsEntity
            ? this.renderPicker()
            : html`
                <slot></slot>
              `
        }
      </ods-expression-field>
    `;
  }

  protected render(): TemplateResult {
    const { showsEntity } = this;
    const text = strings.entityValue;
    return html`
      <div
        role=${showsEntity ? "group" : nothing}
        aria-label=${showsEntity ? this.label : nothing}
      >
        ${this.renderControl()} ${this.renderSettings()}
        <button
          type="button"
          class="text-button"
          .disabled=${this.disabled}
          @click=${showsEntity ? this.writeText : this.chooseEntity}
        >
          ${showsEntity ? text.writeText : text.show}
        </button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-entity-field": OdsEntityField;
  }
}
