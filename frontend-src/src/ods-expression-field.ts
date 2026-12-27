import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { emit } from "./events";
import { isExpressionValue } from "./expressions";
import { CODE_EDITOR, type CodeEditor } from "./home-assistant-elements";
import { strings } from "./strings";
import { evaluateTemplate } from "./studio-api";
import { baseStyles, settingsStyles } from "./studio-styles";
import {
  resultText,
  TemplateWatch,
  type TemplateAnswer,
} from "./template-result";
import type { Dashboard, HomeAssistant } from "./types";

const EMPTY_EXPRESSION = "{{  }}";
/** Another value of these, and what was typed belongs to something else. */
const OWNERS = ["itemId", "fieldKey", "disabled"];
/**
 * Private to Home Assistant's editor: its list, and the places of a suggested function that
 * Tab goes through. Without them the list is not scrolled into view and Tab leaves the field.
 */
const LIST = ".cm-tooltip-autocomplete";
const PLACES = '[class*="cm-snippetField"]';

/**
 * Wraps the control for one field with the `{}` toggle. While the field holds a
 * literal the slotted control shows; while it holds an expression the template editor of
 * Home Assistant does, which suggests entities. Until that can be typed in, and where it does
 * not come, there is a plain text box.
 * It reports intent only; its owner changes the item.
 */
@customElement("ods-expression-field")
export class OdsExpressionField extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      /* Half a row is too narrow for a template and for the list of entities. */
      :host([expression]) {
        grid-column: 1 / -1;
      }
      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 24px;
        gap: 4px;
        align-items: end;
      }
      .expression {
        display: grid;
        gap: 5px;
        min-width: 0;
        color: var(--studio-muted);
        font-size: 10px;
      }
      textarea {
        width: 100%;
        min-height: 28px;
        padding: 6px 8px;
        border: 1px solid var(--primary-color);
        border-radius: 7px;
        background: var(--secondary-background-color, #f3f5f6);
        color: var(--studio-text);
        font-family: var(--code-font-family, monospace);
        font-size: 12px;
        line-height: 1.4;
        resize: none;
        overflow: hidden;
      }
      textarea:disabled {
        opacity: 0.55;
      }
      ha-code-editor {
        --code-editor-background-color: var(
          --secondary-background-color,
          #f3f5f6
        );
        --code-editor-gutter-color: transparent;
        min-width: 0;
        border: 1px solid var(--primary-color);
        border-radius: 7px;
        font-size: 12px;
      }
      ha-code-editor[hidden] {
        display: none;
      }
      .field-help {
        margin: 5px 0 0;
      }
      .field-help.error {
        color: var(--error-color, #db4437);
      }
      .toggle {
        width: 24px;
        height: 24px;
        margin-bottom: 2px;
        padding: 0;
        border: 1px solid var(--studio-border);
        border-radius: 6px;
        background: transparent;
        color: var(--studio-muted);
        font-family: var(--code-font-family, monospace);
        font-size: 11px;
        font-weight: 700;
      }
      .toggle[aria-pressed="true"] {
        border-color: var(--primary-color);
        background: var(--primary-color);
        color: var(--text-primary-color, #fff);
      }
      .toggle:disabled {
        opacity: 0.55;
        cursor: default;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property({ attribute: false }) public dashboard!: Dashboard;
  @property() public label = "";
  @property() public fieldKey = "";
  @property() public itemId = "";
  /** The expression, or undefined while the field holds its literal. */
  @property({ reflect: true }) public expression?: string;
  @property({ type: Boolean }) public disabled = false;

  /** Whether the editor of Home Assistant takes keys, which is some time after it is added. */
  @state() private hasSuggestions = false;

  /** Whether the control has the focus. Only then is its result asked for and shown. */
  @state() private isEditing = false;
  @state() private answer?: TemplateAnswer;
  private readonly result = new TemplateWatch((answer) => {
    this.answer = answer;
  });

  @query("textarea") private box?: HTMLTextAreaElement;
  @query(CODE_EDITOR) private editor?: CodeEditor;
  @query(".expression") private controls?: HTMLElement;
  @query(".toggle") private toggleButton!: HTMLButtonElement;
  private takesFocus = false;
  /** Goes up for new controls, whose own undo knows nothing from before. */
  private round = 0;
  private needsNewControls = false;
  /** What the control had before anything was typed, with its own line ends. */
  private untouched?: string;
  /** What was saved here and has not come back as the expression yet. */
  private saved?: string;

  public connectedCallback(): void {
    super.connectedCallback();
    // Home Assistant makes another CodeMirror when the same panel comes back.
    this.needsNewControls = this.hasUpdated;
    if (this.hasUpdated) this.requestUpdate();
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.hideResult();
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("hass")) this.result.update(this.hass);
    const isOther = OWNERS.some((name) => changed.has(name));
    const isOutside =
      changed.has("expression") && this.expression !== this.saved;
    if (changed.has("expression")) this.saved = undefined;
    if (!isOther && !isOutside && !this.needsNewControls) return;
    this.needsNewControls = false;
    this.round += 1;
    this.untouched = undefined;
    this.saved = undefined;
    this.hasSuggestions = false;
    this.hideResult();
  }

  protected updated(): void {
    this.fitBox();
    if (this.box && this.untouched === undefined) {
      this.untouched = this.box.value;
      void this.loadEditor();
    }
    if (this.takesFocus && this.box) {
      this.takesFocus = false;
      this.box.focus();
      const inside = this.box.value.length - 3;
      this.box.setSelectionRange(inside, inside);
    }
  }

  private async loadEditor(): Promise<void> {
    await customElements.whenDefined(CODE_EDITOR);
    this.requestUpdate();
    await this.updateComplete;
    const { box, editor } = this;
    if (!box || !editor) return;
    try {
      await this.takeOver(box, editor);
    } catch {
      // A part of it did not load or works in another way now, so the text box stays.
      if (!box.isConnected) return;
      this.hasSuggestions = false;
      editor.hidden = true;
    }
  }

  /**
   * The text box stays until every key reaches the editor. What was typed, what is selected
   * and the focus move along. Everything that can fail comes before the box goes.
   */
  private async takeOver(
    box: HTMLTextAreaElement,
    editor: CodeEditor
  ): Promise<void> {
    await editor.updateComplete;
    editor.value = box.value;
    await editor.updateComplete;
    const { codemirror } = editor;
    if (!box.isConnected || !codemirror || editor.value !== box.value) return;
    codemirror.contentDOM.ariaLabel = this.label;
    codemirror.dispatch({
      selection: { anchor: box.selectionStart, head: box.selectionEnd },
    });
    this.showWholeList(codemirror.dom);
    const hasFocus = this.shadowRoot?.activeElement === box;
    this.hasSuggestions = true;
    if (!hasFocus) return;
    editor.hidden = false;
    codemirror.focus();
  }

  /**
   * The list looks for room in the window, but the part of the panel that scrolls can end
   * before. It is added to the editor itself, and gets its place in the next frame.
   */
  private showWholeList(dom: HTMLElement): void {
    const reveal = (): void =>
      dom.querySelector(LIST)?.scrollIntoView({ block: "nearest" });
    new MutationObserver(() => {
      requestAnimationFrame(() => requestAnimationFrame(reveal));
    }).observe(dom, { childList: true });
  }

  private fitBox(): void {
    if (!this.box) return;
    this.box.style.height = "auto";
    this.box.style.height = `${this.box.scrollHeight}px`;
  }

  private change(template: string | null | undefined): void {
    emit(this, "expression-change", { key: this.fieldKey, template });
  }

  private toggle(): void {
    this.takesFocus = this.expression === undefined;
    this.change(this.expression === undefined ? undefined : null);
  }

  /** Typing a brace into the literal control starts an expression. */
  private onLiteralInput(event: Event): void {
    const target = event.composedPath()[0];
    if (
      target instanceof HTMLInputElement &&
      target.type === "text" &&
      target.value.trimStart().startsWith("{")
    ) {
      this.takesFocus = true;
      this.change(EMPTY_EXPRESSION);
    }
  }

  private get draft(): string {
    return (this.hasSuggestions ? this.editor : this.box)?.value ?? "";
  }

  /** A text without delimiters is a literal again. */
  private save(): void {
    // The browser reports a blur, too, when a control is taken away.
    if (this.expression === undefined || this.untouched === undefined) return;
    const { draft } = this;
    if (draft === this.untouched) return;
    this.untouched = draft;
    this.saved = isExpressionValue(draft) ? draft : undefined;
    this.change(this.saved ?? null);
  }

  /** What is typed is not finished when the editor takes the place of the box. */
  private onBoxBlur(): void {
    if (!this.hasSuggestions) this.save();
  }

  /** A text without delimiters becomes a literal, so it has no result. */
  private showResult(): void {
    const { draft, dashboard, itemId, fieldKey } = this;
    this.isEditing = true;
    this.result.follow(
      isExpressionValue(draft)
        ? (hass) => evaluateTemplate(hass, dashboard, itemId, fieldKey, draft)
        : undefined
    );
  }

  private hideResult(): void {
    this.isEditing = false;
    this.result.follow(undefined);
  }

  /** The editor also reports the text that it gets before it is there. */
  private onTyped(): void {
    if (this.isEditing) this.showResult();
  }

  /** What is pressed below the result must not move before the press is a click. */
  private onFocusOut(): void {
    const hide = (): void => {
      if (!this.controls?.matches(":focus-within")) this.hideResult();
    };
    if (!document.documentElement.matches(":active")) {
      hide();
      return;
    }
    const options = { capture: true, once: true };
    window.addEventListener("click", () => window.setTimeout(hide), options);
  }

  /** The focus must not get lost, or the next key would be a shortcut. This saves, too. */
  private leave(): void {
    this.toggleButton.focus();
  }

  /** What the editor of Home Assistant would use, but means something else in the properties. */
  private readonly keysBeforeEditor = {
    capture: true,
    handleEvent: (event: KeyboardEvent): void => {
      const isSave = event.key === "Enter" && (event.ctrlKey || event.metaKey);
      if (isSave) {
        event.preventDefault();
        event.stopPropagation();
        if (isExpressionValue(this.draft)) this.save();
        else this.leave();
      }
      const isInPlace = this.editor?.shadowRoot?.querySelector(PLACES);
      // The browser goes on to the next field, and the editor does not indent the line.
      if (event.key === "Tab" && !isInPlace) event.stopPropagation();
    },
  };

  /** The editor prevents the default of an Escape that closed its list. */
  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.isComposing) return;
    event.stopPropagation();
    if (event.defaultPrevented) return;
    event.preventDefault();
    this.leave();
  }

  private renderBox(expression: string): TemplateResult {
    return html`
      <textarea
        data-expression=${this.fieldKey}
        aria-label=${this.label}
        placeholder=${strings.expression.placeholder}
        rows="1"
        spellcheck="false"
        .value=${expression}
        .disabled=${this.disabled}
        @input=${this.fitBox}
        @blur=${this.onBoxBlur}
        @keydown=${this.onKeyDown}
      ></textarea>
    `;
  }

  /** Its value would not reach an element that is defined later. */
  private renderEditor(expression: string): TemplateResult | typeof nothing {
    if (!customElements.get(CODE_EDITOR)) return nothing;
    return html`
      <ha-code-editor
        data-expression=${this.fieldKey}
        mode="jinja2"
        autocomplete-entities
        linewrap
        dir="ltr"
        .hasToolbar=${false}
        .readOnly=${this.disabled}
        .value=${expression}
        ?hidden=${!this.hasSuggestions}
        @focusout=${this.save}
        @keydown=${this.onKeyDown}
      ></ha-code-editor>
    `;
  }

  private renderTemplate(expression: string): TemplateResult {
    return html`
      <div
        class="expression"
        @keydown=${this.keysBeforeEditor}
        @focusin=${this.showResult}
        @focusout=${this.onFocusOut}
        @input=${this.onTyped}
        @value-changed=${this.onTyped}
      >
        <span>${this.label}</span>
        ${keyed(
          this.round,
          html`
            ${this.hasSuggestions ? nothing : this.renderBox(expression)}
            ${this.renderEditor(expression)}
          `
        )}
      </div>
    `;
  }

  private renderResult(): TemplateResult {
    const { answer } = this;
    const look = answer?.error === undefined ? "" : "error";
    return html`
      <p class="field-help ${look}" role="status">
        ${answer && resultText(answer, this.fieldKey)}
      </p>
    `;
  }

  protected render(): TemplateResult {
    const active = this.expression !== undefined;
    return html`
      <div class="row" @input=${active ? nothing : this.onLiteralInput}>
        ${
          this.expression === undefined
            ? html`
                <slot></slot>
              `
            : this.renderTemplate(this.expression)
        }
        <button
          type="button"
          class="toggle"
          data-toggle=${this.fieldKey}
          aria-pressed=${active ? "true" : "false"}
          aria-label=${strings.expression.toggleLabel(this.label)}
          title=${strings.expression.toggleTooltip}
          .disabled=${this.disabled}
          @click=${this.toggle}
        >
          {}
        </button>
      </div>
      ${this.isEditing ? this.renderResult() : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-expression-field": OdsExpressionField;
  }
}
