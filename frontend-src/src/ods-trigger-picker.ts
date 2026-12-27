import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { emit } from "./events";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import { baseStyles, settingsStyles } from "./studio-styles";
import type { DisplayRule, HomeAssistant } from "./types";

/** Home Assistant loads this element once a selector for triggers is on the page. */
const PICKER = "ha-selector-trigger";
const SELECTOR = { trigger: {} };
const LONGEST_WAIT_MS = 10_000;

/** How often to look whether input that cannot be read is still there. */
const LOOK_MS = 500;

type Triggers = DisplayRule["triggers"];

/** What a field for YAML reports. Other fields have no `isValid`. */
interface FieldNews {
  isValid?: boolean;
}

/** Home Assistant's own picker for what starts a rule. It says if that does not come. */
@customElement("ods-trigger-picker")
export class OdsTriggerPicker extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      p {
        margin: 0;
      }
      ha-alert {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public triggers: Triggers = [];
  @property({ type: Boolean }) public disabled = false;

  @state() private hasTexts = false;
  @state() private progress: "loading" | "late" | "ready" = "loading";

  /** What the picker has. With other objects it would close what is open in it. */
  private shown: Triggers = [];
  /** The same for the page: what it gave last, or what was reported to it. */
  private known: Triggers = [];
  /** What the page gave for each copy that the picker got. */
  private readonly originals = new WeakMap<
    Triggers[number],
    Triggers[number]
  >();
  /** The fields with input that the picker keeps to itself, because it cannot use it. */
  private readonly unread = new Set<EventTarget>();
  private wasUnread = false;
  /** A field whose input can be used, while its event is on the way out of the picker. */
  private reporting?: EventTarget;
  private timer?: ReturnType<typeof setTimeout>;
  private look?: ReturnType<typeof setInterval>;

  public constructor() {
    super();
    // The picker stops the events of its fields. Only while they go in can they be seen.
    this.addEventListener("value-changed", this.onField, { capture: true });
  }

  public connectedCallback(): void {
    super.connectedCallback();
    this.forgetGone();
    this.lookForGone();
    void this.load();
  }

  public disconnectedCallback(): void {
    clearTimeout(this.timer);
    clearInterval(this.look);
    super.disconnectedCallback();
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    // After a change, the page needs a moment to give it back.
    if (!changed.has("triggers")) return;
    const { triggers, known } = this;
    this.known = triggers;
    if (triggers === known || sortedJson(triggers) === sortedJson(known)) {
      return;
    }
    // The picker changes old triggers in place to how they are written today.
    this.shown = triggers.map((trigger) => structuredClone(trigger));
    this.shown.forEach((copy, index) => {
      this.originals.set(copy, triggers[index]);
    });
  }

  protected updated(): void {
    const isUnread = this.unread.size > 0;
    if (isUnread === this.wasUnread) return;
    this.wasUnread = isUnread;
    this.lookForGone();
    emit(this, "triggers-unread", { isUnread });
  }

  /** Nothing tells that a field is gone, such as when its trigger is deleted. */
  private lookForGone(): void {
    clearInterval(this.look);
    if (this.unread.size === 0) return;
    this.look = setInterval(this.forgetGone, LOOK_MS);
  }

  private readonly forgetGone = (): void => {
    for (const field of this.unread) {
      const isGone = field instanceof Node && !field.isConnected;
      if (isGone) this.unread.delete(field);
    }
    this.requestUpdate();
  };

  /** What is typed as YAML is unread until the picker reports it, which it does at once. */
  private readonly onField = (event: Event): void => {
    const { isValid } = (event as CustomEvent<FieldNews>).detail;
    if (isValid === undefined) return;
    const [field] = event.composedPath();
    this.unread.add(field);
    this.reporting = isValid ? field : undefined;
    // By then the event was everywhere.
    queueMicrotask(() => {
      this.reporting = undefined;
    });
    this.requestUpdate();
  };

  private async load(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.progress = "late";
    }, LONGEST_WAIT_MS);
    await this.loadTexts();
    this.hasTexts = true;
    await customElements.whenDefined(PICKER);
    clearTimeout(this.timer);
    this.progress = "ready";
  }

  /** The texts of the picker are those of another page, which may not be loaded yet. */
  private async loadTexts(): Promise<void> {
    try {
      await this.hass.loadFragmentTranslation?.("config");
    } catch {
      // It still works, but with some texts missing.
    }
  }

  private onChange(event: CustomEvent<{ value: unknown }>): void {
    event.stopPropagation();
    const { value } = event.detail;
    if (!Array.isArray(value)) return;
    if (this.reporting) this.unread.delete(this.reporting);
    this.shown = value;
    // Who edits one there makes another object of it. The rest stays as it was given. An object
    // of the picker is not copied, because the picker still fills in the ID of a new webhook.
    const triggers = this.shown.map(
      (trigger) => this.originals.get(trigger) ?? trigger
    );
    this.known = triggers;
    emit(this, "triggers-change", { triggers });
  }

  private renderProgress(): TemplateResult | typeof nothing {
    const { loadingPicker, pickerMissing } = strings.displays.rules.page;
    if (this.progress === "loading") {
      return html`
        <p class="field-help" role="status">${loadingPicker}</p>
      `;
    }
    if (this.progress === "ready") return nothing;
    return html`
      <ha-alert alert-type="error">${pickerMissing}</ha-alert>
    `;
  }

  /** It has to be there while it loads, because that is what loads it. */
  private renderPicker(): TemplateResult | typeof nothing {
    if (!this.hasTexts) return nothing;
    return html`
      <ha-selector
        .hass=${this.hass}
        .selector=${SELECTOR}
        .value=${this.shown}
        .disabled=${this.disabled}
        @value-changed=${this.onChange}
      ></ha-selector>
    `;
  }

  protected render(): TemplateResult {
    return html`
      ${this.renderProgress()} ${this.renderPicker()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-trigger-picker": OdsTriggerPicker;
  }
}
