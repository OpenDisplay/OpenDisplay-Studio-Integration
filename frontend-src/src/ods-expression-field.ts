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
import { isExpressionValue } from "./expressions";
import { CODE_EDITOR, type CodeEditor } from "./home-assistant-elements";
import { strings } from "./strings";
import { baseStyles } from "./studio-styles";

const EMPTY_EXPRESSION = "{{  }}";
/** Marks the places of a suggested function that Tab goes through, as in `state_attr`. */
const LIST = ".cm-tooltip-autocomplete";
const DETAILS = ".completion-info-popover";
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

  @property() public label = "";
  @property() public fieldKey = "";
  /** The expression, or undefined while the field holds its literal. */
  @property({ reflect: true }) public expression?: string;
  @property({ type: Boolean }) public disabled = false;

  /** Whether the editor of Home Assistant takes keys, which is some time after it is added. */
  @state() private hasSuggestions = false;

  @query("textarea") private box?: HTMLTextAreaElement;
  @query(CODE_EDITOR) private editor?: CodeEditor;
  @query(".toggle") private toggleButton!: HTMLButtonElement;
  private takesFocus = false;

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("expression") && this.expression === undefined) {
      this.hasSuggestions = false;
    }
  }

  protected updated(changed: PropertyValues<this>): void {
    this.fitBox();
    if (this.takesFocus && this.box) {
      this.takesFocus = false;
      this.box.focus();
      const inside = this.box.value.length - 3;
      this.box.setSelectionRange(inside, inside);
    }
    if (changed.has("expression") && changed.get("expression") === undefined) {
      void this.loadEditor();
    }
  }

  /** The text box stays until every key would reach the editor. What was typed moves along. */
  private async loadEditor(): Promise<void> {
    await customElements.whenDefined(CODE_EDITOR);
    this.requestUpdate();
    await this.updateComplete;
    const { box, editor } = this;
    try {
      await editor?.updateComplete;
    } catch {
      // A part of it could not be loaded. The text box does the work.
      return;
    }
    if (!box?.isConnected || !editor?.codemirror) return;
    const hadFocus = this.shadowRoot?.activeElement === box;
    const anchor = box.selectionStart;
    editor.value = box.value;
    this.hasSuggestions = true;
    await Promise.all([this.updateComplete, editor.updateComplete]);
    this.followEditor(editor);
    if (!hadFocus) return;
    editor.codemirror?.focus();
    editor.codemirror?.dispatch({ selection: { anchor } });
  }

  /**
   * Gives the editor its name, which has no property for that, and shows all of its list. The
   * list looks for room in the window, but the part of the panel that scrolls can end before.
   * The details of what is chosen in it would cover it. A narrow window has none, either.
   */
  private followEditor(editor: CodeEditor): void {
    const showParts = (): void => {
      const { contentDOM, dom } = editor.codemirror ?? {};
      if (contentDOM) contentDOM.ariaLabel = this.label;
      const details = editor.shadowRoot?.querySelector<HTMLElement>(DETAILS);
      if (details) details.style.display = "none";
      const list = dom?.querySelector(LIST);
      const reveal = (): void => list?.scrollIntoView({ block: "nearest" });
      // It gets its place in the next frame.
      if (list) requestAnimationFrame(() => requestAnimationFrame(reveal));
    };
    showParts();
    if (!editor.shadowRoot) return;
    new MutationObserver(showParts).observe(editor.shadowRoot, {
      childList: true,
      subtree: true,
    });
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
    const { draft, expression } = this;
    // The browser reports a blur, too, when a control is taken away.
    if (expression === undefined || draft === expression) return;
    this.change(isExpressionValue(draft) ? draft : null);
  }

  /** What is typed is not finished when the editor takes the place of the box. */
  private onBoxBlur(): void {
    if (!this.hasSuggestions) this.save();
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
      <div class="expression" @keydown=${this.keysBeforeEditor}>
        <span>${this.label}</span>
        ${this.hasSuggestions ? nothing : this.renderBox(expression)}
        ${this.renderEditor(expression)}
      </div>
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
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-expression-field": OdsExpressionField;
  }
}
