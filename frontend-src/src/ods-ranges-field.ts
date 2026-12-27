import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { emit, type OdsEvent } from "./events";
import {
  canAddRange,
  isIdle,
  newRange,
  rangesOf,
  withoutRange,
  withRangeValues,
} from "./ranges";
import type { Shade } from "./shades";
import { strings } from "./strings";
import { baseStyles, fieldListStyles, fieldStyles } from "./studio-styles";
import type {
  HomeAssistant,
  PaletteId,
  PrimitiveField,
  WidgetRange,
} from "./types";
import "./ods-value-field";

/** The two things a range keeps, described like fields of a primitive. */
const startField = (): PrimitiveField => ({
  key: "from",
  label: strings.rangesField.from,
  shape: "number",
  section: "appearance",
  decimal: true,
  optional: true,
});

const colorField = (): PrimitiveField => ({
  key: "color",
  label: strings.rangesField.color,
  shape: "color",
  section: "appearance",
});

/**
 * The colored ranges of a scale, as many as the user wants: for each, where it starts and
 * its color. The first needs no start; the others do nothing until one is typed. It reports
 * the new list with `primitive-field-change`.
 */
@customElement("ods-ranges-field")
export class OdsRangesField extends LitElement {
  static styles = [
    baseStyles,
    fieldStyles,
    fieldListStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .range {
        margin-bottom: 6px;
      }
      .range.idle {
        opacity: 0.55;
      }
      .hint {
        margin: 0 0 6px;
        color: var(--studio-muted);
        font-size: 11px;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property({ attribute: false }) public field!: PrimitiveField;
  @property({ attribute: false }) public value: unknown;
  @property({ attribute: false }) public palette: PaletteId = "bwr";
  /** Whether a color of any code can be picked. */
  @property({ type: Boolean }) public anyColor = false;
  @property({ attribute: false }) public shades: Shade[] = [];
  @property({ type: Boolean }) public disabled = false;

  private get list(): WidgetRange[] {
    return rangesOf(this.value);
  }

  private change(list: WidgetRange[]): void {
    emit(this, "primitive-field-change", { key: this.field.key, value: list });
  }

  private onRangeChange(
    index: number,
    event: OdsEvent<"primitive-field-change">
  ): void {
    event.stopPropagation();
    const { key, value } = event.detail;
    this.change(withRangeValues(this.list, index, { [key]: value }));
  }

  private removeAt(index: number): void {
    this.change(withoutRange(this.list, index));
  }

  private add(): void {
    this.change([...this.list, newRange(this.palette, this.list)]);
  }

  private renderRange(range: WidgetRange, index: number): TemplateResult {
    const label = strings.rangesField.remove(index + 1);
    return html`
      <div
        class="field-row range ${isIdle(this.list, index) ? "idle" : ""}"
        data-range=${index}
      >
        <ods-value-field
          .field=${startField()}
          .value=${range.from}
          .palette=${this.palette}
          .disabled=${this.disabled}
          @primitive-field-change=${(
            event: OdsEvent<"primitive-field-change">
          ) => this.onRangeChange(index, event)}
        ></ods-value-field>
        <ods-value-field
          .hass=${this.hass}
          .field=${colorField()}
          compact
          .value=${range.color}
          .palette=${this.palette}
          .anyColor=${this.anyColor}
          .shades=${this.shades}
          .disabled=${this.disabled}
          @primitive-field-change=${(
            event: OdsEvent<"primitive-field-change">
          ) => this.onRangeChange(index, event)}
        ></ods-value-field>
        <button
          type="button"
          class="remove"
          title=${label}
          aria-label=${label}
          .disabled=${this.disabled}
          @click=${() => this.removeAt(index)}
        >
          <ha-icon icon="mdi:close"></ha-icon>
        </button>
      </div>
    `;
  }

  protected render(): TemplateResult {
    const list = this.list;
    return html`
      <p class="hint">${strings.rangesField.hint}</p>
      ${list.map((range, index) => this.renderRange(range, index))}
      <button
        type="button"
        class="add"
        .disabled=${this.disabled || !canAddRange(this.field, list)}
        @click=${this.add}
      >
        <ha-icon icon="mdi:plus"></ha-icon>
        ${strings.rangesField.add}
      </button>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-ranges-field": OdsRangesField;
  }
}
