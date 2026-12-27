import type { HomeAssistant } from "./types";

type Trigger = Record<string, unknown>;

/** The kinds that this one knows, with the field in which each is typed. */
const KINDS = {
  time: { key: "at", label: "Time", type: "time" },
  state: { key: "entity_id", label: "Entity", type: "text" },
  event: { key: "event_type", label: "Event", type: "text" },
  "event.received": { key: "target", label: "Target", type: "text" },
  webhook: { key: "webhook_id", label: "Webhook ID", type: "text" },
} as const;

/** Like Home Assistant, it writes an old trigger as it is written today, in the given object. */
const migrate = (trigger: Trigger): Trigger => {
  if (Array.isArray(trigger)) trigger.forEach(migrate);
  if ("platform" in trigger) {
    trigger.trigger ??= trigger.platform;
    delete trigger.platform;
  }
  return trigger;
};

/** What is wrong has no value. JSON is YAML too, and the harness reads nothing else. */
const parsed = (yaml: string): { value?: Trigger; isValid: boolean } => {
  try {
    return { value: JSON.parse(yaml) as Trigger, isValid: true };
  } catch {
    return { isValid: false };
  }
};

/**
 * The harness's stand-in for the trigger picker of Home Assistant. Like that one it reports a
 * trigger that is not complete yet, but only YAML that it can read, and it draws itself anew if
 * it gets other objects.
 */
class DemoTriggerPicker extends HTMLElement {
  public hass?: HomeAssistant;
  private given?: Trigger[];
  private triggers: Trigger[] = [];
  /** Those whose YAML is open. The same object stays open, a copy of it does not. */
  private readonly opened = new WeakSet<Trigger>();
  private isDisabled = false;
  private readonly root = this.attachShadow({ mode: "open" });

  set value(value: Trigger[]) {
    if (value === this.given) return;
    this.triggers = value.map(migrate);
    this.given = value;
    this.draw();
  }
  set disabled(value: boolean) {
    if (value === this.isDisabled) return;
    this.isDisabled = value;
    this.draw();
  }

  connectedCallback(): void {
    this.draw();
  }

  private draw(): void {
    this.root.replaceChildren(
      ...this.triggers.map((trigger, index) => this.row(trigger, index)),
      this.button("Add time", () => this.add({ trigger: "time", at: "" })),
      this.button("Add entity", () =>
        this.add({ trigger: "state", entity_id: "" })
      ),
      this.button("Add webhook", () =>
        this.add({ trigger: "webhook", webhook_id: "" })
      )
    );
  }

  private button(text: string, act: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.disabled = this.isDisabled;
    button.addEventListener("click", act);
    return button;
  }

  private row(trigger: Trigger, index: number): HTMLElement {
    const { key, label, type } = KINDS[trigger.trigger as keyof typeof KINDS];
    const change = (changed: Trigger): void =>
      this.report(this.triggers.with(index, changed));
    const row = document.createElement("div");
    // Home Assistant does that in the object, too, and tells nobody.
    if (trigger.webhook_id === "") trigger.webhook_id = "made-up";
    const value = trigger[key];
    const text = typeof value === "object" ? JSON.stringify(value) : value;
    const input = this.input(label, String(text), (typed) =>
      change({ ...trigger, [key]: typed })
    );
    input.type = type;
    const { context } = trigger as { context?: { user_id: string } };
    if (context) {
      const user = this.input("User", context.user_id, (value) => {
        // As in Home Assistant, only the outer object is another one.
        context.user_id = value;
        change({ ...trigger });
      });
      row.append(user);
    }
    const open = (): void => {
      this.opened.add(trigger);
      input.replaceWith(this.yaml(trigger, change));
    };
    row.append(input, this.button("Edit in YAML", open));
    if (this.opened.has(trigger)) open();
    row.append(
      this.button("Remove", () => {
        this.report(this.triggers.toSpliced(index, 1));
        this.draw();
      })
    );
    return row;
  }

  private input(
    label: string,
    value: string,
    change: (value: string) => void
  ): HTMLInputElement {
    const input = document.createElement("input");
    input.value = value;
    input.disabled = this.isDisabled;
    input.setAttribute("aria-label", label);
    input.addEventListener("input", () => change(input.value));
    return input;
  }

  private yaml(
    trigger: Trigger,
    change: (trigger: Trigger) => void
  ): HTMLTextAreaElement {
    const field = document.createElement("textarea");
    field.value = JSON.stringify(trigger);
    field.setAttribute("aria-label", "YAML");
    field.addEventListener("input", () => {
      const detail = parsed(field.value);
      const options = { detail, bubbles: true, composed: true };
      field.dispatchEvent(new CustomEvent("value-changed", options));
    });
    field.addEventListener("value-changed", (event) => {
      event.stopPropagation();
      const { value } = (event as CustomEvent<{ value?: Trigger }>).detail;
      if (!value) return;
      this.opened.add(value);
      change(migrate(value));
    });
    return field;
  }

  private add(trigger: Trigger): void {
    this.report([...this.triggers, trigger]);
    this.draw();
    [...this.root.querySelectorAll("input")].at(-1)?.focus();
  }

  private report(triggers: Trigger[]): void {
    this.triggers = triggers;
    this.given = triggers;
    this.dispatchEvent(
      new CustomEvent("value-changed", {
        detail: { value: triggers },
        bubbles: true,
        composed: true,
      })
    );
  }
}

/** Of the many selectors, the panel uses only this one directly. */
class DemoSelector extends HTMLElement {
  private readonly root = this.attachShadow({ mode: "open" });
  private given: { value?: Trigger[]; disabled?: boolean } = {};

  set value(value: Trigger[]) {
    this.give({ value });
  }
  set disabled(disabled: boolean) {
    this.give({ disabled });
  }

  connectedCallback(): void {
    // What is set on an element that is not defined yet would hide its setters.
    void customElements.whenDefined("ha-selector-trigger").then(() => {
      this.root.replaceChildren(document.createElement("ha-selector-trigger"));
      this.give({});
    });
  }

  private give(given: typeof this.given): void {
    this.given = { ...this.given, ...given };
    if (this.root.firstElementChild) {
      Object.assign(this.root.firstElementChild, this.given);
    }
  }
}

const load = (): void => {
  if (customElements.get("ha-selector-trigger")) return;
  customElements.define("ha-selector-trigger", DemoTriggerPicker);
};

// With `?hold-picker` it is not there until the event comes, as while a connection is slow.
if (new URLSearchParams(location.search).has("hold-picker")) {
  window.addEventListener("load-picker", load);
} else load();
if (!customElements.get("ha-selector")) {
  customElements.define("ha-selector", DemoSelector);
}
