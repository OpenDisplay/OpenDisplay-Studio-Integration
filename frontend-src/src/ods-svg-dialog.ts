import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { inputValue } from "./dom";
import { emit, type OdsEvent } from "./events";
import {
  dialogStyles,
  ModalDialog,
  modalStyles,
  pictureDialogStyles,
} from "./modal-dialog";
import { strings } from "./strings";
import * as api from "./studio-api";
import { baseStyles, chromeStyles, fieldStyles } from "./studio-styles";
import { drawingFailure, ignoredTexts, readDrawing } from "./svg-drawing";
import type { CheckedDrawing, HomeAssistant } from "./types";
import "./ods-file-drop";

/**
 * Asks for the text of an SVG drawing and shows what the backend makes of it. Only a checked
 * drawing can be added, with `drawing-add`. The page gets its PNG and never the SVG itself.
 */
@customElement("ods-svg-dialog")
export class OdsSvgDialog extends LitElement {
  static styles = [
    baseStyles,
    chromeStyles,
    fieldStyles,
    modalStyles,
    dialogStyles,
    pictureDialogStyles,
    css`
      textarea.compact {
        height: 120px;
        margin-top: 5px;
      }
      .answer {
        display: grid;
        gap: 12px;
      }
      img {
        justify-self: center;
        max-width: 100%;
        max-height: min(34vh, 320px);
        border: 1px solid var(--studio-border);
        border-radius: 8px;
        background: white;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  /** How many characters the pictures of the dashboard can still have. */
  @property({ type: Number }) public left = 0;

  @state() private text = "";
  @state() private checking = false;
  @state() private checked?: CheckedDrawing;
  @state() private failure = "";
  /** Counts the texts, because an answer to an older one does not count any more. */
  private round = 0;

  @query("textarea") private field?: HTMLTextAreaElement;

  protected readonly modal = new ModalDialog(this, () => this.close(), {
    // The pasted text would be lost.
    staysOnClickBeside: true,
    start: () => this.field,
  });

  private close(): void {
    emit(this, "drawing-close");
  }

  private useText(text: string): void {
    this.round += 1;
    this.text = text;
    this.checking = false;
    this.checked = undefined;
    this.failure = "";
  }

  private refuse(error: unknown): void {
    this.useText(this.text);
    this.failure = drawingFailure(error, this.left);
  }

  private onInput(event: Event): void {
    this.useText(inputValue(event));
  }

  private async onFiles(event: OdsEvent<"files-pick">): Promise<void> {
    event.stopPropagation();
    this.useText(this.text);
    const { round } = this;
    try {
      const text = await readDrawing(event.detail.files[0]);
      if (round === this.round) this.useText(text);
    } catch (error) {
      if (round === this.round) this.refuse(error);
    }
  }

  private async check(): Promise<void> {
    if (this.checking) return;
    this.useText(this.text);
    this.checking = true;
    const { round, hass, text, left } = this;
    try {
      const checked = await api.checkDrawing(hass, text, left);
      if (round === this.round) this.checked = checked;
    } catch (error) {
      if (round === this.round) this.refuse(error);
    } finally {
      if (round === this.round) this.checking = false;
    }
  }

  private add(): void {
    const { checked: drawing } = this;
    if (!drawing) return;
    if (drawing.url.length <= this.left) emit(this, "drawing-add", { drawing });
    // Another picture took the room meanwhile.
    else this.refuse({ code: "image_too_large" });
  }

  private renderField(): TemplateResult {
    const text = strings.svgDrawing;
    return html`
      <ods-file-drop
        compact
        .label=${text.choose}
        accept=".svg,image/svg+xml"
        @files-pick=${this.onFiles}
      >
        <label slot="label" for="drawing-text">${text.text}</label>
        <textarea
          id="drawing-text"
          class="compact mono"
          aria-describedby="drawing-help"
          spellcheck="false"
          .value=${this.text}
          @input=${this.onInput}
        ></textarea>
      </ods-file-drop>
    `;
  }

  private renderIgnored({ ignored }: CheckedDrawing): TemplateResult | string {
    if (ignored.length === 0) return "";
    return html`
      <ha-alert alert-type="warning" .title=${strings.svgDrawing.leftOut}>
        ${ignoredTexts(ignored).join(" ")}
      </ha-alert>
    `;
  }

  private renderAnswer(): TemplateResult | typeof nothing {
    const { failure, checked } = this;
    if (failure) {
      return html`
        <ha-alert alert-type="error">${failure}</ha-alert>
      `;
    }
    if (!checked) return nothing;
    return html`
      <img src=${checked.picture} alt=${strings.svgDrawing.picture} />
      ${this.renderIgnored(checked)}
    `;
  }

  private renderFooter(): TemplateResult {
    const { check, checking, add } = strings.svgDrawing;
    return html`
      <footer>
        <ha-button appearance="plain" @click=${this.close}>
          ${strings.common.cancel}
        </ha-button>
        <ha-button
          appearance="filled"
          .disabled=${!this.text.trim()}
          @click=${this.check}
        >
          ${this.checking ? checking : check}
        </ha-button>
        <ha-button
          variant="brand"
          appearance="filled"
          .disabled=${!this.checked}
          @click=${this.add}
        >
          ${add}
        </ha-button>
      </footer>
    `;
  }

  protected render(): TemplateResult {
    const text = strings.svgDrawing;
    return html`
      <dialog class="scrim" tabindex="-1" aria-labelledby="drawing-title">
        <section class="dialog">
          <header>
            <h2 id="drawing-title">${text.title}</h2>
            <button
              class="icon-button"
              title=${strings.common.close}
              aria-label=${strings.common.close}
              @click=${this.close}
            >
              <ha-icon icon="mdi:close"></ha-icon>
            </button>
          </header>
          <div class="body">
            <p id="drawing-help">${text.help}</p>
            ${this.renderField()}
            <div class="answer" role="status">${this.renderAnswer()}</div>
          </div>
          ${this.renderFooter()}
        </section>
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-svg-dialog": OdsSvgDialog;
  }
}
