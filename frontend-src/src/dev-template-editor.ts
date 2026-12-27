import type { TemplateAnswer } from "./template-result";
import type { HomeAssistant } from "./types";

/**
 * What the backend answers for the few templates that the harness needs: one entity, whether
 * it is off, or something else as it is written. Half a template has an error.
 */
export const evaluatedTemplate = (
  template: string,
  states: HomeAssistant["states"] = {}
): TemplateAnswer => {
  const [, name, entity] =
    /(states|is_state)\('([^']+)'[^)]*\) \}\}$/.exec(template) ?? [];
  const dependencies = {
    entities: entity ? [entity] : [],
    domains: [],
    allStates: false,
    usesTime: false,
  };
  if (!template.endsWith("}}")) {
    const error = "TemplateSyntaxError: unexpected end of template";
    return { error, dependencies };
  }
  const state = states[entity]?.state ?? "unknown";
  if (name === "is_state") return { value: state === "off", dependencies };
  const written = template.slice(2, -2).trim().replaceAll("'", "");
  return { value: name ? state : written, dependencies };
};

const ENTITIES = [
  { id: "sensor.kitchen_power", name: "Oven" },
  { id: "sensor.kitchen_temperature", name: "Kitchen temperature" },
  { id: "sensor.living_room_temperature", name: "Living room temperature" },
];

const STYLES = `
  :host { display: block; position: relative; }
  [contenteditable] { min-height: 1.4em; padding: 16px; white-space: pre-wrap; }
  .cm-tooltip-autocomplete { position: absolute; left: 40px; width: 250px; box-sizing: border-box; }
  li { height: 40px; }
`;

/**
 * The harness's stand-in for `ha-code-editor`, which is CodeMirror. Like that one it cannot be
 * typed in at first, suggests entities by name and id where a template takes one, keeps every
 * key to itself, and has a meaning of its own for Escape, Enter with Ctrl and Tab. Its undo
 * takes back every change of the text, also one from outside.
 */
class DemoTemplateEditor extends HTMLElement {
  public readonly updateComplete: Promise<void>;
  public codemirror?: object;
  private selected = { anchor: 0, head: 0 };
  private text = "";
  private readonly earlier: string[] = [];
  private readonly root = this.attachShadow({ mode: "open" });
  private readonly dom = document.createElement("div");
  private readonly contentDOM = document.createElement("div");
  private readonly list = document.createElement("ul");

  constructor() {
    super();
    const styles = document.createElement("style");
    styles.textContent = STYLES;
    this.contentDOM.contentEditable = "plaintext-only";
    this.contentDOM.role = "textbox";
    this.list.className = "cm-tooltip-autocomplete";
    this.list.role = "listbox";
    this.dom.append(this.contentDOM);
    this.root.append(styles, this.dom);
    this.contentDOM.addEventListener("input", () => {
      this.remember();
      this.suggest();
    });
    this.contentDOM.addEventListener("keydown", (event) => this.onKey(event));
    this.addEventListener("keydown", (event) => event.stopPropagation());
    this.updateComplete = isHeld ? this.load() : Promise.resolve(this.start());
  }

  get value(): string {
    return this.contentDOM.textContent;
  }
  set value(value: string) {
    const text = value.replaceAll("\r\n", "\n");
    if (text === this.value) return;
    this.contentDOM.textContent = text;
    // The first text is there from the start.
    if (this.text) this.remember();
    else this.text = text;
  }

  private remember(): void {
    this.earlier.push(this.text);
    this.text = this.value;
    this.tell();
  }

  private tell(): void {
    const detail = { value: this.value };
    this.dispatchEvent(
      new CustomEvent("value-changed", {
        detail,
        bubbles: true,
        composed: true,
      })
    );
  }

  private async load(): Promise<void> {
    await new Promise((resolve) =>
      window.addEventListener("load-template-editor", resolve, { once: true })
    );
    this.start();
  }

  private start(): void {
    this.codemirror = {
      dom: this.dom,
      contentDOM: this.contentDOM,
      focus: () => {
        this.contentDOM.focus();
        this.select();
      },
      dispatch: isBroken
        ? undefined
        : ({ selection }: { selection: { anchor: number; head?: number } }) => {
            const { anchor, head = anchor } = selection;
            this.selected = { anchor, head };
            if (this.root.activeElement) this.select();
          },
    };
  }

  /** It is only there for the browser while the editor has the focus. */
  private select(): void {
    const text = this.contentDOM.firstChild;
    const { anchor, head } = this.selected;
    if (text) getSelection()?.setBaseAndExtent(text, anchor, text, head);
  }

  /** What is typed inside the quotes of `states('…')`, in any case. */
  private get word(): string {
    const suggests =
      this.getAttribute("mode") === "jinja2" &&
      this.hasAttribute("autocomplete-entities");
    if (!suggests) return "";
    return /\{\{ *states\('([^']+)$/.exec(this.value)?.[1].toLowerCase() ?? "";
  }

  private suggest(): void {
    const { word } = this;
    const fitting = ENTITIES.filter(({ id, name }) =>
      `${name} ${id}`.toLowerCase().includes(word)
    );
    this.list.replaceChildren(
      ...fitting.map(({ id, name }) => {
        const row = document.createElement("li");
        row.role = "option";
        row.dataset.entity = id;
        row.textContent = `${id} ${name}`;
        return row;
      })
    );
    if (word && fitting.length > 0) this.dom.append(this.list);
    else this.list.remove();
  }

  private onKey(event: KeyboardEvent): void {
    const isOpen = this.list.isConnected;
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      this.list.remove();
    } else if (event.key === "Enter" && isOpen) {
      event.preventDefault();
      const id = this.list.querySelector("li")?.dataset.entity ?? "";
      this.write(this.value.slice(0, -this.word.length) + id);
      this.list.remove();
    } else if (event.key === "Enter" && event.ctrlKey) {
      event.preventDefault();
      this.write(`${this.value}\n`);
    } else if (event.key === "z" && event.ctrlKey) {
      event.preventDefault();
      const text = this.earlier.pop() ?? this.text;
      this.contentDOM.textContent = text;
      this.text = text;
      this.tell();
    } else if (event.key === "Tab") {
      event.preventDefault();
      this.write(`  ${this.value}`);
    }
  }

  private write(text: string): void {
    this.contentDOM.textContent = text;
    this.remember();
    this.selected = { anchor: text.length, head: text.length };
    this.select();
  }
}

/**
 * Only with `?template-editor`. Without it a template has its plain text box, as when Home
 * Assistant has no such element. `hold` keeps it from being ready until an event comes, and
 * `broken` is one of another version, which cannot do all that is asked of it.
 */
const wanted = new URLSearchParams(location.search).get("template-editor");
const isHeld = wanted === "hold";
const isBroken = wanted === "broken";
if (wanted !== null && !customElements.get("ha-code-editor")) {
  customElements.define("ha-code-editor", DemoTemplateEditor);
}
