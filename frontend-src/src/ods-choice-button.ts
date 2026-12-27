import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import type { Choice } from "./display-schedules";
import { emit } from "./events";
import { REOPEN_GUARD_MS } from "./ods-popover";
import { baseStyles, popoverEntryStyles, stateStyles } from "./studio-styles";

/** A button that asks for one of several things. */
@customElement("ods-choice-button")
export class OdsChoiceButton extends LitElement {
  static styles = [
    baseStyles,
    popoverEntryStyles,
    stateStyles,
    css`
      :host {
        min-width: 0;
      }
      .popover-entry {
        overflow-wrap: anywhere;
        white-space: normal;
      }
      p {
        margin: 8px 0 0;
        color: var(--studio-muted);
        font-size: 12px;
        line-height: 1.45;
      }
    `,
  ];

  @property() public label = "";
  /** What it does, for those who only hear it, if the label does not say enough. */
  @property() public spoken?: string;
  @property() public icon = "";
  /** Stands above the choices. */
  @property() public heading = "";
  /** Stands below them. */
  @property() public help = "";
  @property({ attribute: false }) public choices: Array<Choice<unknown>> = [];
  @property({ type: Number }) public width = 220;
  @property({ type: Boolean }) public disabled = false;
  /** With a single choice there is nothing to ask. */
  @property({ type: Boolean, attribute: "skips-single" })
  public skipsSingle = false;

  /** Where the button is on screen while the choices are shown. */
  @state() private anchor?: DOMRect;
  @query(".change") private button!: HTMLElement;
  @query(".popover-entry") private firstChoice?: HTMLElement;

  private closedAt = 0;

  /** It can be asked for before the button is drawn. */
  public async focus(): Promise<void> {
    await this.updateComplete;
    this.button.focus();
  }

  protected willUpdate(): void {
    if (this.disabled) this.anchor = undefined;
  }

  private get asks(): boolean {
    return !this.skipsSingle || this.choices.length !== 1;
  }

  private async open(): Promise<void> {
    const isJustClosed = Date.now() - this.closedAt < REOPEN_GUARD_MS;
    if (this.disabled || isJustClosed) return;
    if (!this.asks) return this.pick(this.choices[0].value);
    this.anchor = this.button.getBoundingClientRect();
    await this.updateComplete;
    this.firstChoice?.focus();
  }

  private close(): void {
    this.closedAt = Date.now();
    this.anchor = undefined;
  }

  private pick(value: unknown): void {
    this.anchor = undefined;
    emit(this, "choice-pick", { value });
  }

  private renderChoices(): TemplateResult | typeof nothing {
    if (!this.anchor) return nothing;
    return html`
      <ods-popover
        .heading=${this.heading}
        .anchor=${this.anchor}
        .width=${this.width}
        @popover-close=${this.close}
      >
        ${this.choices.map(
          ({ value, label }) => html`
            <button
              type="button"
              class="popover-entry"
              @click=${() => this.pick(value)}
            >
              ${label}
            </button>
          `
        )}
        ${
          this.help
            ? html`
                <p>${this.help}</p>
              `
            : nothing
        }
      </ods-popover>
    `;
  }

  protected render(): TemplateResult {
    // With `disabled` it would lose the focus.
    return html`
      <button
        type="button"
        class="change"
        aria-label=${this.spoken ?? nothing}
        aria-haspopup=${this.asks ? "dialog" : nothing}
        aria-disabled=${this.disabled ? "true" : "false"}
        @click=${this.open}
      >
        <ha-icon icon=${this.icon}></ha-icon>
        ${this.label}
      </button>
      ${this.renderChoices()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-choice-button": OdsChoiceButton;
  }
}
