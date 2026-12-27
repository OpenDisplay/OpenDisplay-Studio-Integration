import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { emit } from "./events";
import { hexFromRgb, rgbFromHex, type Rgb } from "./color-codes";
import {
  colorLabel,
  lackingColorHex,
  lackingColorLabel,
  PALETTE_SWATCHES,
  sourceColorHex,
  storedColor,
} from "./palettes";
import type { Shade } from "./shades";
import { strings } from "./strings";
import { baseStyles } from "./studio-styles";
import type { HaFormSchema, HomeAssistant, PaletteId } from "./types";

/**
 * The colors the display can show, as swatches with their names ("Panel colours" in the
 * color picker of the reference designer on an e-paper display). A stored color that the display
 * lacks comes first. With `anyColor` Home Assistant's own field picks any other, and there is no
 * accent. A field that may be empty also offers "None".
 */
@customElement("ods-color-picker")
export class OdsColorPicker extends LitElement {
  static styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
        max-height: 260px;
        overflow: auto;
      }
      button {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        height: 30px;
        padding: 0 8px;
        border: 1px solid var(--studio-border);
        border-radius: 7px;
        background: var(--studio-surface);
        font-size: 11px;
        text-align: start;
      }
      button:hover {
        border-color: var(--primary-color);
      }
      button[aria-pressed="true"] {
        border-color: var(--primary-color);
        box-shadow: inset 0 0 0 1px var(--primary-color);
      }
      .swatch {
        flex: none;
        width: 16px;
        height: 16px;
        border: 1px solid var(--studio-border);
        border-radius: 4px;
      }
      .swatch.none {
        background: repeating-conic-gradient(#bbb 0 25%, #fff 0 50%) 0 0 / 8px
          8px;
      }
      .wide {
        grid-column: 1 / -1;
      }
      .wide,
      [data-color="none"] {
        height: auto;
        min-height: 30px;
        padding: 4px 8px;
      }
      .wide .name,
      [data-color="none"] .name {
        white-space: normal;
      }
      h3 {
        grid-column: 1 / -1;
        margin: 4px 0 0;
        font-size: 12px;
      }
      ha-form {
        grid-column: 1 / -1;
        /* Home Assistant loads its field when it is first needed. */
        min-height: 72px;
      }
      .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property() public palette: PaletteId = "bw";
  /** The stored value of the field, or an empty string for none; `undefined` marks nothing. */
  @property() public value?: string = "";
  /** Whether the field may be left without a color. */
  @property({ type: Boolean }) public nullable = false;

  /** Whether a color of any code can be picked. */
  @property({ type: Boolean }) public anyColor = false;
  @property({ attribute: false }) public shades: Shade[] = [];

  /** What an empty field is called. */
  @property() public emptyLabel = strings.colors.none;

  @state() private isFieldShown = false;

  @query("ha-form") private form?: HTMLElement | null;

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("anyColor") && !this.anyColor) this.isFieldShown = false;
  }

  /** The focus stays on the button: Home Assistant's color field has no way to take it. */
  private async toggleField(): Promise<void> {
    this.isFieldShown = !this.isFieldShown;
    await this.updateComplete;
    this.form?.scrollIntoView({ block: "nearest" });
  }

  private onFieldChange(event: CustomEvent<{ value: { color?: Rgb } }>): void {
    event.stopPropagation();
    const { color } = event.detail.value;
    if (color) this.choose(storedColor(hexFromRgb(color)));
  }

  private choose(color: string | null): void {
    emit(this, "color-change", { color });
  }

  private renderChoice(
    value: string | null,
    label: string,
    swatch: TemplateResult,
    isWide = false
  ): TemplateResult {
    const selected = (value ?? "") === this.value;
    return html`
      <button
        type="button"
        class=${isWide ? "wide" : ""}
        data-color=${value ?? "none"}
        aria-pressed=${selected ? "true" : "false"}
        @click=${() => this.choose(value)}
      >
        ${swatch}
        <span class="name">${label}</span>
      </button>
    `;
  }

  private renderNone(): TemplateResult | typeof nothing {
    if (!this.nullable) return nothing;
    return this.renderChoice(
      null,
      this.emptyLabel,
      html`
        <span class="swatch none"></span>
      `
    );
  }

  private renderLacking(): TemplateResult | typeof nothing {
    const { value, palette } = this;
    if (this.shades.some((shade) => shade.value === value)) return nothing;
    const hex = value && lackingColorHex(value, palette);
    if (!hex) return nothing;
    return this.renderChoice(
      value,
      strings.colors.lacking(lackingColorLabel(value)),
      html`
        <span class="swatch" style=${`background:${hex}`}></span>
      `,
      true
    );
  }

  private renderAnyColor(): TemplateResult | typeof nothing {
    if (!this.anyColor) return nothing;
    const { custom, customField } = strings.colors;
    const hex = sourceColorHex(this.value ?? "");
    const schema: HaFormSchema[] = [
      { name: "color", label: customField, selector: { color_rgb: {} } },
    ];
    return html`
      <button
        type="button"
        class="wide"
        aria-expanded=${this.isFieldShown ? "true" : "false"}
        @click=${this.toggleField}
      >
        <span class="name">${custom}</span>
      </button>
      ${
        this.isFieldShown
          ? html`
              <ha-form
                .hass=${this.hass}
                .data=${{ color: hex && rgbFromHex(hex) }}
                .schema=${schema}
                .computeLabel=${(entry: HaFormSchema) => entry.label}
                @value-changed=${this.onFieldChange}
              ></ha-form>
            `
          : nothing
      }
    `;
  }

  private renderSwatch(
    value: string,
    id: string,
    background: string
  ): TemplateResult {
    return this.renderChoice(
      value,
      colorLabel(id),
      html`
        <span class="swatch" style=${`background:${background}`}></span>
      `
    );
  }

  protected render(): TemplateResult {
    const colors = PALETTE_SWATCHES[this.palette];
    return html`
      <div class="grid">
        ${this.renderLacking()} ${this.renderNone()}
        ${colors.map(({ value, id, hex }) => this.renderSwatch(value, id, hex))}
        ${
          this.shades.length
            ? html`
                <h3>${strings.colors.madeOfDots}</h3>
              `
            : nothing
        }
        ${this.shades.map(({ value, id, background }) => this.renderSwatch(value, id, background))}
        ${this.renderAnyColor()}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-color-picker": OdsColorPicker;
  }
}
