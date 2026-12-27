import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { emit } from "./events";
import { dialogStyles, ModalDialog, modalStyles } from "./modal-dialog";
import { strings } from "./strings";
import { baseStyles, chromeStyles } from "./studio-styles";

/**
 * A modal asking the user to confirm an action; clicking outside it cancels. With a
 * `discardLabel` there is a third way out, and that one loses something, not confirming.
 * More to look at goes into its slot. Without a `confirmLabel` nothing can be confirmed.
 */
@customElement("ods-confirm-dialog")
export class OdsConfirmDialog extends LitElement {
  static styles = [
    baseStyles,
    chromeStyles,
    modalStyles,
    dialogStyles,
    css`
      .dialog {
        display: flex;
        flex-direction: column;
        width: min(var(--confirm-width, 430px), 100%);
        overflow: hidden;
      }
      .dialog > header {
        padding-bottom: 12px;
      }
      /* Only the text scrolls, so the title and the buttons are always there. */
      .content {
        min-height: 0;
        overflow: auto;
      }
      .content > p {
        margin: 0;
        padding: 4px 20px 18px;
        color: var(--studio-muted);
        font-size: 13px;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .content > ha-alert {
        display: block;
        margin: 0 20px 18px;
      }
      ha-button[hidden] {
        display: none !important;
      }
      .names {
        display: grid;
        gap: 6px;
        margin: 0;
        padding: 0 20px 18px 38px;
        font-size: 13px;
        line-height: 1.4;
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property() public eyebrow = "";
  @property() public heading = "";
  @property() public body = "";
  @property() public confirmLabel = "";
  @property() public discardLabel = "";
  @property() public cancelLabel = "";
  /** What the action is about, one line each. */
  @property({ attribute: false }) public names: string[] = [];

  /** The action is on its way, so there is nothing to choose. */
  @property({ type: Boolean }) public busy = false;
  /** Why the action failed; the question stays. */
  @property() public error = "";

  protected readonly modal = new ModalDialog(this, () => this.cancel());

  private cancel(): void {
    if (this.busy) return;
    emit(this, "confirm-cancel");
  }

  /** Starts at the top again, for when what had the focus went away. */
  public focus(): void {
    this.modal.focus();
  }

  /** The second click of two was meant for what was there before. */
  private accept(event: MouseEvent): void {
    if (event.detail > 1) return;
    emit(this, "confirm-accept");
  }

  private discard(): void {
    emit(this, "confirm-discard");
  }

  private renderDiscard(): TemplateResult | typeof nothing {
    if (!this.discardLabel) return nothing;
    return html`
      <ha-button
        variant="danger"
        appearance="plain"
        .disabled=${this.busy}
        @click=${this.discard}
      >
        ${this.discardLabel}
      </ha-button>
    `;
  }

  private renderError(): TemplateResult | typeof nothing {
    if (!this.error) return nothing;
    return html`
      <ha-alert alert-type="error" role="alert">${this.error}</ha-alert>
    `;
  }

  private renderNames(): TemplateResult | typeof nothing {
    if (this.names.length === 0) return nothing;
    return html`
      <ul class="names">
        ${this.names.map(
          (name) => html`
            <li>${name}</li>
          `
        )}
      </ul>
    `;
  }

  protected render(): TemplateResult {
    return html`
      <dialog
        class="scrim"
        tabindex="-1"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-content"
      >
        <section class="dialog">
          <header>
            <div>
              <span class="eyebrow">${this.eyebrow}</span>
              <h2 id="confirm-title">${this.heading}</h2>
            </div>
            <button
              class="icon-button"
              aria-label=${strings.common.close}
              @click=${this.cancel}
            >
              <ha-icon icon="mdi:close"></ha-icon>
            </button>
          </header>
          <div id="confirm-content" class="content">
            <p ?hidden=${!this.body}>${this.body}</p>
            ${this.renderNames()} ${this.renderError()}
            <slot></slot>
          </div>
          <footer>
            <ha-button
              appearance="plain"
              .disabled=${this.busy}
              @click=${this.cancel}
            >
              ${this.cancelLabel || strings.common.cancel}
            </ha-button>
            ${this.renderDiscard()}
            <ha-button
              ?hidden=${!this.confirmLabel}
              variant=${this.discardLabel ? "brand" : "danger"}
              appearance="filled"
              .disabled=${this.busy}
              @click=${this.accept}
            >
              ${this.confirmLabel}
            </ha-button>
          </footer>
        </section>
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-confirm-dialog": OdsConfirmDialog;
  }
}
