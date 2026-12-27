import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { emit } from "./events";
import { openEntityPicker, type EntityPicker } from "./home-assistant-elements";
import { strings } from "./strings";
import type { HomeAssistant } from "./types";

/**
 * The entity that a field of an element depends on, in Home Assistant's own picker. It reports
 * `entity-pick`, only for the element it shows now and never without an entity.
 */
@customElement("ods-entity-choice")
export class OdsEntityChoice extends LitElement {
  static styles = css`
    :host,
    ha-entity-picker {
      display: block;
      min-width: 0;
    }
  `;

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property() public itemId = "";
  @property() public value = "";
  @property({ type: Boolean }) public disabled = false;

  @query("ha-entity-picker") private picker?: EntityPicker;

  /** Opens the list, once Home Assistant has it and if this is still on the page then. */
  public async open(): Promise<void> {
    await this.updateComplete;
    const { picker } = this;
    if (!picker) return;
    const isWanted = (): boolean =>
      picker === this.picker && picker.isConnected;
    await openEntityPicker(picker, isWanted);
  }

  private onPicked(event: CustomEvent<{ value?: string }>): void {
    event.stopPropagation();
    // It reports only when its list has closed, and may belong to another element by then.
    if (event.currentTarget !== this.picker || !this.isConnected) return;
    const entity = event.detail.value;
    if (entity) emit(this, "entity-pick", { entity });
  }

  /** What is typed to find an entity is no text of the field. */
  private onSearch(event: Event): void {
    event.stopPropagation();
  }

  protected render(): TemplateResult {
    const picker = html`
      <ha-entity-picker
        .hass=${this.hass}
        .value=${this.value}
        .label=${strings.entityValue.entity}
        .hideClearIcon=${true}
        .disabled=${this.disabled}
        @input=${this.onSearch}
        @value-changed=${this.onPicked}
      ></ha-entity-picker>
    `;
    return html`
      ${keyed(this.itemId, picker)}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-entity-choice": OdsEntityChoice;
  }
}
