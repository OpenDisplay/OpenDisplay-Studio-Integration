import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { emit } from "./events";
import { REOPEN_GUARD_MS } from "./ods-popover";
import { buttonTrigger, timeTrigger } from "./rule-triggers";
import { strings } from "./strings";
import { baseStyles, popoverEntryStyles, stateStyles } from "./studio-styles";
import type { DisplayButton } from "./types";

const POPOVER_WIDTH = 220;

/** The short ways to what starts most rules: a time, and a button of the display itself. */
@customElement("ods-trigger-shortcuts")
export class OdsTriggerShortcuts extends LitElement {
  static styles = [
    baseStyles,
    popoverEntryStyles,
    stateStyles,
    css`
      :host {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
      .popover-entry {
        overflow-wrap: anywhere;
        white-space: normal;
      }
    `,
  ];

  @property({ attribute: false }) public buttons: DisplayButton[] = [];
  @property({ type: Boolean }) public disabled = false;

  /** Where the shortcut is on screen while the user picks one of several buttons. */
  @state() private anchor?: DOMRect;
  @query(".popover-entry") private firstButton?: HTMLElement;

  private closedAt = 0;

  protected willUpdate(): void {
    if (this.disabled || this.buttons.length < 2) this.anchor = undefined;
  }

  private addTime(): void {
    if (!this.disabled) emit(this, "trigger-add", { trigger: timeTrigger() });
  }

  private addButton(button: DisplayButton): void {
    this.anchor = undefined;
    if (this.disabled) return;
    emit(this, "trigger-add", { trigger: buttonTrigger(button) });
  }

  private async onButton(event: Event): Promise<void> {
    const isJustClosed = Date.now() - this.closedAt < REOPEN_GUARD_MS;
    if (this.disabled || isJustClosed) return;
    const [button] = this.buttons;
    if (this.buttons.length === 1) {
      this.addButton(button);
      return;
    }
    this.anchor = (event.currentTarget as HTMLElement).getBoundingClientRect();
    await this.updateComplete;
    this.firstButton?.focus();
  }

  private close(): void {
    this.closedAt = Date.now();
    this.anchor = undefined;
  }

  private renderShortcut(
    label: string,
    icon: string,
    press: (event: Event) => void,
    opensMenu = false
  ): TemplateResult {
    // With `disabled` it would lose the focus.
    return html`
      <button
        type="button"
        class="change"
        aria-haspopup=${opensMenu ? "dialog" : nothing}
        aria-disabled=${this.disabled ? "true" : "false"}
        @click=${press}
      >
        <ha-icon icon=${icon}></ha-icon>
        ${label}
      </button>
    `;
  }

  private renderButtons(): TemplateResult | typeof nothing {
    if (!this.anchor) return nothing;
    return html`
      <ods-popover
        .heading=${strings.displays.rules.page.whichButton}
        .anchor=${this.anchor}
        .width=${POPOVER_WIDTH}
        @popover-close=${this.close}
      >
        ${this.buttons.map(
          (button) => html`
            <button
              type="button"
              class="popover-entry"
              @click=${() => this.addButton(button)}
            >
              ${button.name}
            </button>
          `
        )}
      </ods-popover>
    `;
  }

  protected render(): TemplateResult {
    const { atTime, onButton } = strings.displays.rules.page;
    const { length } = this.buttons;
    return html`
      ${this.renderShortcut(atTime, "mdi:clock-outline", this.addTime)}
      ${
        length > 0
          ? this.renderShortcut(
              onButton,
              "mdi:gesture-tap-button",
              this.onButton,
              length > 1
            )
          : nothing
      }
      ${this.renderButtons()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-trigger-shortcuts": OdsTriggerShortcuts;
  }
}
