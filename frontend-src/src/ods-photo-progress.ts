import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { emit } from "./events";
import { strings } from "./strings";
import { baseStyles, hintStyles, settingsStyles } from "./studio-styles";

/**
 * Says that a photo is on its way, with a way to cancel it, and then where it is. Home Assistant
 * does not tell how much of it has arrived, so the bar only moves.
 */
@customElement("ods-photo-progress")
export class OdsPhotoProgress extends LitElement {
  static styles = [
    baseStyles,
    hintStyles,
    settingsStyles,
    css`
      :host {
        display: flex;
        justify-content: center;
      }
      .progress {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 8px 12px;
        width: min(360px, 100%);
        padding: 10px 14px;
        border: 1px solid var(--studio-border);
        color: var(--studio-text);
        font-size: 13px;
      }
      .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .text-button {
        min-height: 32px;
      }
      .bar {
        grid-column: 1 / -1;
        height: 4px;
        overflow: hidden;
        border-radius: 2px;
        background: var(--studio-accent-soft);
      }
      .bar::before {
        content: "";
        display: block;
        width: 40%;
        height: 100%;
        border-radius: inherit;
        background: var(--studio-accent);
        animation: pass 1.4s ease-in-out infinite;
      }
      @keyframes pass {
        from {
          transform: translateX(-100%);
        }
        to {
          transform: translateX(250%);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .bar::before {
          width: 100%;
          opacity: 0.6;
          animation: none;
        }
      }
    `,
  ];

  /** The name of the file; empty while none is on its way. */
  @property() public name = "";

  /** What became of the last one. */
  @property() public news = "";

  private closeNews(): void {
    emit(this, "photo-news-close");
  }

  private renderNews(): TemplateResult | typeof nothing {
    if (!this.news) return nothing;
    return html`
      <ha-alert
        class="hint"
        alert-type="success"
        dismissable
        @alert-dismissed-clicked=${this.closeNews}
      >
        <div class="hint-text" role="group" tabindex="0">${this.news}</div>
      </ha-alert>
    `;
  }

  private cancel(): void {
    emit(this, "photo-cancel");
  }

  private renderProgress(): TemplateResult | typeof nothing {
    if (!this.name) return nothing;
    const { uploading, uploadingFile } = strings.photo;
    return html`
      <span class="name" title=${this.name}>${uploadingFile(this.name)}</span>
      <button type="button" class="text-button" @click=${this.cancel}>
        ${strings.common.cancel}
      </button>
      <div class="bar" role="progressbar" aria-label=${uploading}></div>
    `;
  }

  /** The place is there from the start, so that a screen reader says what comes into it. */
  protected render(): TemplateResult {
    return html`
      <div role="status" class=${this.name ? "hint progress" : ""}>
        ${this.renderProgress()}
      </div>
      ${this.renderNews()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-photo-progress": OdsPhotoProgress;
  }
}
