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
 * typed in at first, suggests entities by name and id, keeps every key to itself, and has a
 * meaning of its own for Escape, Enter with Ctrl and Tab.
 */
class DemoTemplateEditor extends HTMLElement {
  public readonly updateComplete: Promise<void>;
  public codemirror?: object;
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
    this.contentDOM.addEventListener("input", () => this.suggest());
    this.contentDOM.addEventListener("keydown", (event) => this.onKey(event));
    this.addEventListener("keydown", (event) => event.stopPropagation());
    this.updateComplete = isHeld ? this.load() : Promise.resolve(this.start());
  }

  get value(): string {
    return this.contentDOM.textContent;
  }
  set value(value: string) {
    if (value !== this.value) this.contentDOM.textContent = value;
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
      focus: () => this.contentDOM.focus(),
      dispatch: ({ selection }: { selection: { anchor: number } }) =>
        this.moveTo(selection.anchor),
    };
  }

  private moveTo(place: number): void {
    const text = this.contentDOM.firstChild;
    if (text) getSelection()?.collapse(text, place);
  }

  /** What is typed after the last quote, in any case. */
  private get word(): string {
    return /'([^']+)$/.exec(this.value)?.[1].toLowerCase() ?? "";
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
    } else if (event.key === "Tab") {
      event.preventDefault();
      this.write(`  ${this.value}`);
    }
  }

  private write(text: string): void {
    this.contentDOM.textContent = text;
    this.moveTo(text.length);
  }
}

/**
 * Only with `?template-editor`. Without it a template has its plain text box, as when Home
 * Assistant has no such element. `hold` keeps it from being ready until an event comes.
 */
const wanted = new URLSearchParams(location.search).get("template-editor");
const isHeld = wanted === "hold";
if (wanted !== null && !customElements.get("ha-code-editor")) {
  customElements.define("ha-code-editor", DemoTemplateEditor);
}
