import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { live } from "lit/directives/live.js";
import { emit } from "./events";
import { strings } from "./strings";
import { baseStyles, fieldStyles } from "./studio-styles";
import type { PrimitiveField } from "./types";

/**
 * A whole number around 0 that the user moves by eye. The number follows the slider, but only the
 * end of a drag reports a value with `primitive-field-change`, so a drag is one undo step. In the
 * middle, where it changes nothing, it has none.
 */
@customElement("ods-slider-field")
export class OdsSliderField extends LitElement {
  static styles = [
    baseStyles,
    fieldStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .head {
        display: flex;
        align-items: center;
        gap: 4px;
        height: 20px;
      }
      .field-label {
        flex: 1;
        min-width: 0;
        margin: 0;
      }
      output {
        font-family: var(--code-font-family, monospace);
        font-size: 11px;
      }
      button {
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        padding: 0;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: var(--studio-muted);
        --mdc-icon-size: 14px;
      }
      button:hover {
        background: var(--studio-accent-soft);
        color: var(--studio-text);
      }
      /* A finger that moves up or down on it scrolls the properties. */
      input {
        display: block;
        width: 100%;
        height: 24px;
        margin: 0;
        accent-color: var(--studio-accent);
        touch-action: pan-y;
      }
    `,
  ];

  @property({ attribute: false }) public field!: PrimitiveField;
  @property({ type: Number }) public value = 0;
  @property({ type: Boolean }) public disabled = false;

  /** Where the slider is while the user moves it. */
  @state() private moved?: number;
  /** How often a drag was cancelled. */
  @state() private cancelled = 0;
  @query("input") private slider?: HTMLInputElement;

  private onMove(): void {
    const value = this.slider?.valueAsNumber;
    // Back where it began, a browser reports no end of the drag.
    this.moved = value === this.value ? undefined : value;
  }

  /** A browser also says this of a slider that goes away in a drag, just before it does. */
  private async onMoved(): Promise<void> {
    const value = this.moved;
    await Promise.resolve();
    if (value !== undefined && this.isConnected) this.report(value);
  }

  /** Only a new slider lets go of a pointer that is still down. */
  private async cancelMove(): Promise<void> {
    this.moved = undefined;
    this.cancelled += 1;
    await this.updateComplete;
    this.slider?.focus();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || this.moved === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    void this.cancelMove();
  }

  private report(value: number): void {
    // It shows the new value once its owner has taken it.
    this.moved = undefined;
    this.requestUpdate();
    emit(this, "primitive-field-change", {
      key: this.field.key,
      value: value === 0 ? null : value,
    });
  }

  private reset(): void {
    // The button goes away with the value.
    this.slider?.focus();
    this.report(0);
  }

  private renderReset(value: number): TemplateResult | typeof nothing {
    if (value === 0 || this.disabled) return nothing;
    const text = strings.inspector.resetSlider(this.field.label);
    return html`
      <button
        type="button"
        aria-label=${text}
        title=${text}
        @click=${this.reset}
      >
        <ha-icon icon="mdi:restore"></ha-icon>
      </button>
    `;
  }

  protected render(): TemplateResult {
    const { label, min, max } = this.field;
    const value = this.moved ?? this.value;
    return html`
      <div class="head">
        <span class="field-label">${label}</span>
        ${this.renderReset(value)}
        <output>${value > 0 ? `+${value}` : value}</output>
      </div>
      ${keyed(
        this.cancelled,
        html`
          <input
            type="range"
            aria-label=${label}
            min=${min}
            max=${max}
            .value=${live(String(value))}
            .disabled=${this.disabled}
            @input=${this.onMove}
            @change=${this.onMoved}
            @keydown=${this.onKeyDown}
            @pointercancel=${this.cancelMove}
          />
        `
      )}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-slider-field": OdsSliderField;
  }
}
