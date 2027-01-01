import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { hasFiles } from "./dom";
import { emit } from "./events";
import { baseStyles, settingsStyles } from "./studio-styles";

/**
 * A bar to drop files on, with a button to pick them instead. What is in its slot stands
 * beside the button. The compact one for a field has no bar: its content takes the files,
 * and the button stands beside its label.
 */
@customElement("ods-file-drop")
export class OdsFileDrop extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: block;
        margin-bottom: 18px;
      }
      .drop {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px 14px;
        padding: 14px 16px;
        border: 1px dashed var(--studio-border);
        border-radius: 12px;
        background: var(--studio-surface);
      }
      .drop.over {
        border-color: var(--studio-accent);
        background: var(--studio-accent-soft);
      }
      :host([compact]) {
        margin: 0;
      }
      .compact {
        border-radius: 8px;
      }
      .compact.over {
        outline: 2px dashed var(--studio-accent);
        outline-offset: 2px;
        background: var(--studio-accent-soft);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0 8px;
      }
      .text-button {
        min-height: 24px;
        margin-inline-start: auto;
      }
      .text-button:disabled {
        opacity: 0.55;
        cursor: default;
      }
      .hint {
        flex: 1 1 160px;
        color: var(--studio-muted);
        font-size: 12px;
      }
      .hint strong {
        display: block;
        color: var(--studio-text);
        font-size: 13px;
      }
    `,
  ];

  @property() public hint = "";
  @property() public limit = "";
  @property() public label = "";
  /** What the button says while the last files are worked on. It takes no others then. */
  @property() public busyLabel = "";
  @property() public accept = "";
  @property({ type: Boolean }) public multiple = false;
  @property({ type: Boolean, reflect: true }) public compact = false;
  @property({ type: Boolean }) public disabled = false;

  @state() private dragging = false;

  @query("input") private input?: HTMLInputElement;

  private pick(files: FileList | null | undefined): void {
    if (!files?.length || this.busyLabel) return;
    emit(this, "files-pick", { files: [...files] });
  }

  private onFilesChosen(): void {
    const { input } = this;
    this.pick(input?.files);
    // The same file can be chosen again.
    if (input) input.value = "";
  }

  private chooseFiles(): void {
    if (!this.busyLabel) this.input?.click();
  }

  private onDragOver(event: DragEvent): void {
    if (this.disabled || !hasFiles(event)) return;
    event.preventDefault();
    this.dragging = true;
  }

  private onDragLeave(): void {
    this.dragging = false;
  }

  private onDrop(event: DragEvent): void {
    if (this.disabled) return;
    event.preventDefault();
    this.dragging = false;
    this.pick(event.dataTransfer?.files);
  }

  private renderInput(): TemplateResult {
    return html`
      <input
        type="file"
        accept=${this.accept}
        ?multiple=${this.multiple}
        hidden
        aria-label=${this.label}
        @change=${this.onFilesChosen}
      />
    `;
  }

  private renderCompact(): TemplateResult {
    return html`
      <div
        class="compact ${this.dragging ? "over" : ""}"
        @dragover=${this.onDragOver}
        @dragleave=${this.onDragLeave}
        @drop=${this.onDrop}
      >
        <div class="head">
          <slot name="label"></slot>
          <button
            type="button"
            class="text-button"
            .disabled=${this.disabled}
            @click=${this.chooseFiles}
          >
            ${this.label}
          </button>
        </div>
        <slot></slot>
        ${this.renderInput()}
      </div>
    `;
  }

  protected render(): TemplateResult {
    if (this.compact) return this.renderCompact();
    return html`
      <div
        class="drop ${this.dragging ? "over" : ""}"
        @dragover=${this.onDragOver}
        @dragleave=${this.onDragLeave}
        @drop=${this.onDrop}
      >
        <ha-icon icon="mdi:file-upload-outline"></ha-icon>
        <span class="hint">
          <strong>${this.hint}</strong>
          ${this.limit}
        </span>
        <ha-button appearance="filled" @click=${this.chooseFiles}>
          ${this.busyLabel || this.label}
        </ha-button>
        <slot></slot>
        ${this.renderInput()}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-file-drop": OdsFileDrop;
  }
}
