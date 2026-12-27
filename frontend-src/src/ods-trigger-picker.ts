import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { emit } from "./events";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import { baseStyles, settingsStyles } from "./studio-styles";
import type { DisplayRule, HomeAssistant } from "./types";

/** Home Assistant loads this element once a selector for triggers is on the page. */
const PICKER = "ha-selector-trigger";
const SELECTOR = { trigger: {} };
const LONGEST_WAIT_MS = 10_000;

/** Home Assistant's own picker for what starts a rule. It says if that does not come. */
@customElement("ods-trigger-picker")
export class OdsTriggerPicker extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      p {
        margin: 0;
      }
      ha-alert {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public triggers: DisplayRule["triggers"] = [];
  @property({ type: Boolean }) public disabled = false;

  @state() private hasTexts = false;
  @state() private progress: "loading" | "late" | "ready" = "loading";

  /** What the picker has. With other objects it would close what is open in it. */
  private shown: DisplayRule["triggers"] = [];
  private timer?: ReturnType<typeof setTimeout>;

  public connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  public disconnectedCallback(): void {
    clearTimeout(this.timer);
    super.disconnectedCallback();
  }

  protected willUpdate(): void {
    const isOther = sortedJson(this.triggers) !== sortedJson(this.shown);
    if (isOther) this.shown = this.triggers;
  }

  private async load(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.progress = "late";
    }, LONGEST_WAIT_MS);
    await this.loadTexts();
    this.hasTexts = true;
    await customElements.whenDefined(PICKER);
    clearTimeout(this.timer);
    this.progress = "ready";
  }

  /** The texts of the picker are those of another page, which may not be loaded yet. */
  private async loadTexts(): Promise<void> {
    try {
      await this.hass.loadFragmentTranslation?.("config");
    } catch {
      // It still works, but with some texts missing.
    }
  }

  private onChange(event: CustomEvent<{ value: unknown }>): void {
    event.stopPropagation();
    const { value } = event.detail;
    if (!Array.isArray(value)) return;
    this.shown = value;
    emit(this, "triggers-change", { triggers: value });
  }

  private renderProgress(): TemplateResult | typeof nothing {
    const { loadingPicker, pickerMissing } = strings.displays.rules.page;
    if (this.progress === "loading") {
      return html`
        <p class="field-help" role="status">${loadingPicker}</p>
      `;
    }
    if (this.progress === "ready") return nothing;
    return html`
      <ha-alert alert-type="error">${pickerMissing}</ha-alert>
    `;
  }

  /** It has to be there while it loads, because that is what loads it. */
  private renderPicker(): TemplateResult | typeof nothing {
    if (!this.hasTexts) return nothing;
    return html`
      <ha-selector
        .hass=${this.hass}
        .selector=${SELECTOR}
        .value=${this.shown}
        .disabled=${this.disabled}
        @value-changed=${this.onChange}
      ></ha-selector>
    `;
  }

  protected render(): TemplateResult {
    return html`
      ${this.renderProgress()} ${this.renderPicker()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-trigger-picker": OdsTriggerPicker;
  }
}
