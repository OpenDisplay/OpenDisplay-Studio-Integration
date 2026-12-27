import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { emit, type OdsEvent } from "./events";
import { buttonTrigger, timeTrigger } from "./rule-triggers";
import { strings } from "./strings";
import { baseStyles, stateStyles } from "./studio-styles";
import type { DisplayButton } from "./types";
import "./ods-choice-button";

/** The short ways to what starts most rules: a time, and a button of the display itself. */
@customElement("ods-trigger-shortcuts")
export class OdsTriggerShortcuts extends LitElement {
  static styles = [
    baseStyles,
    stateStyles,
    css`
      :host {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
    `,
  ];

  @property({ attribute: false }) public buttons: DisplayButton[] = [];
  @property({ type: Boolean }) public disabled = false;

  private addTime(): void {
    if (!this.disabled) emit(this, "trigger-add", { trigger: timeTrigger() });
  }

  private addButton(button: DisplayButton): void {
    if (this.disabled) return;
    emit(this, "trigger-add", { trigger: buttonTrigger(button) });
  }

  private onChoice(event: OdsEvent<"choice-pick">): void {
    this.addButton(event.detail.value as DisplayButton);
  }

  private renderShortcut(
    label: string,
    icon: string,
    press: () => void
  ): TemplateResult {
    // With `disabled` it would lose the focus.
    return html`
      <button
        type="button"
        class="change"
        aria-disabled=${this.disabled ? "true" : "false"}
        @click=${press}
      >
        <ha-icon icon=${icon}></ha-icon>
        ${label}
      </button>
    `;
  }

  private renderButtons(): TemplateResult | typeof nothing {
    const { onButton, whichButton } = strings.displays.rules.page;
    const icon = "mdi:gesture-tap-button";
    const [first, ...others] = this.buttons;
    if (!first) return nothing;
    if (others.length === 0) {
      return this.renderShortcut(onButton, icon, () => this.addButton(first));
    }
    return html`
      <ods-choice-button
        .icon=${icon}
        .label=${onButton}
        .heading=${whichButton}
        .choices=${this.buttons.map((one) => ({ value: one, label: one.name }))}
        .disabled=${this.disabled}
        @choice-pick=${this.onChoice}
      ></ods-choice-button>
    `;
  }

  protected render(): TemplateResult {
    const { atTime } = strings.displays.rules.page;
    return html`
      ${this.renderShortcut(atTime, "mdi:clock-outline", this.addTime)}
      ${this.renderButtons()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-trigger-shortcuts": OdsTriggerShortcuts;
  }
}
