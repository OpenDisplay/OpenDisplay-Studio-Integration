import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { emit, type OdsEvent } from "./events";
import { buttonTrigger, timeTrigger } from "./rule-triggers";
import { strings } from "./strings";
import { baseStyles, stateStyles } from "./studio-styles";
import { areaStarts, swipeStarts } from "./touch-starts";
import type { Dashboard, DisplayButton, ScheduledDisplay } from "./types";
import "./ods-choice-button";

/** The short ways to what starts most rules: a time, and buttons and touch of the display. */
@customElement("ods-trigger-shortcuts")
export class OdsTriggerShortcuts extends LitElement {
  static styles = [
    baseStyles,
    stateStyles,
    css`
      :host {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
    `,
  ];

  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];
  @property({ type: Boolean }) public disabled = false;

  private addTime(): void {
    if (!this.disabled) emit(this, "trigger-add", { trigger: timeTrigger() });
  }

  private onChoice(event: OdsEvent<"choice-pick">): void {
    const trigger = buttonTrigger(event.detail.value as DisplayButton);
    emit(this, "trigger-add", { trigger });
  }

  private renderTime(): TemplateResult {
    // With `disabled` it would lose the focus.
    return html`
      <button
        type="button"
        class="change"
        aria-disabled=${this.disabled ? "true" : "false"}
        @click=${this.addTime}
      >
        <ha-icon icon="mdi:clock-outline"></ha-icon>
        ${strings.displays.rules.page.atTime}
      </button>
    `;
  }

  private renderStarts(
    starts: DisplayButton[],
    icon: string,
    label: string,
    heading = label
  ): TemplateResult | typeof nothing {
    if (starts.length === 0) return nothing;
    return html`
      <ods-choice-button
        .icon=${icon}
        .label=${label}
        .heading=${heading}
        .choices=${starts.map((one) => ({ value: one, label: one.name }))}
        .disabled=${this.disabled}
        skips-single
        @choice-pick=${this.onChoice}
      ></ods-choice-button>
    `;
  }

  protected render(): TemplateResult {
    const { display, dashboards } = this;
    const { onButton, whichButton, onArea, bySwipe } =
      strings.displays.rules.page;
    const areas = areaStarts(display, dashboards);
    const swipes = swipeStarts(display);
    return html`
      ${this.renderTime()}
      ${this.renderStarts(
        display.buttons ?? [],
        "mdi:gesture-tap-button",
        onButton,
        whichButton
      )}
      ${this.renderStarts(areas, "mdi:gesture-tap", onArea)}
      ${this.renderStarts(swipes, "mdi:gesture-swipe", bySwipe)}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-trigger-shortcuts": OdsTriggerShortcuts;
  }
}
