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
  value: unknown;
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
  /** The same as text, without what the picker itself changed in it. */
  private known?: string;
  /** What was given to the picker, each with the copy that it got. */
  private given: Array<{ trigger: Triggers[number]; copy: Triggers[number] }> =
    [];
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
    const json = sortedJson(this.triggers);
    if (json === this.known) return;
    this.known = json;
    // The picker changes old triggers in place to how they are written today.
    this.given = this.triggers.map((trigger) => ({
      trigger,
      copy: structuredClone(trigger),
    }));
    this.shown = this.given.map(({ copy }) => copy);
  }

  protected updated(): void {
    const isUnread = this.unread.size > 0;
    if (isUnread === this.wasUnread) return;
    this.wasUnread = isUnread;
    clearInterval(this.look);
    if (isUnread) this.look = setInterval(this.forgetGone, LOOK_MS);
    emit(this, "triggers-unread", { isUnread });
  }

  /** Nothing tells that a field is gone, such as when its trigger is deleted. */
  private readonly forgetGone = (): void => {
    for (const field of this.unread) {
      const isGone = field instanceof Node && !field.isConnected;
      if (isGone) this.unread.delete(field);
    }
    this.requestUpdate();
  };

  /** YAML that is wrong, or a mere word in it, gets no further than its field. */
  private readonly onField = (event: Event): void => {
    const { value, isValid } = (event as CustomEvent<FieldNews>).detail;
    if (isValid === undefined) return;
    const [field] = event.composedPath();
    const isRead = isValid && typeof value === "object";
    if (isRead) this.unread.delete(field);
    else this.unread.add(field);
    this.reporting = isValid ? field : undefined;
    // By then the event was everywhere.
    queueMicrotask(() => {
      this.reporting = undefined;
    });
    this.requestUpdate();
  };

  /** One that only the picker itself changed stays as it was. */
  private asGiven(trigger: Triggers[number]): Triggers[number] {
    const json = sortedJson(trigger);
    const same = this.given.find(({ copy }) => sortedJson(copy) === json);
    return same ? same.trigger : structuredClone(trigger);
  }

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
    const triggers = this.shown.map((trigger) => this.asGiven(trigger));
    this.known = sortedJson(triggers);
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
