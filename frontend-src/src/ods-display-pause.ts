import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { pauseChoices, pausedText } from "./display-pause";
import type { DisplaySave } from "./display-saves";
import { emit, type OdsEvent } from "./events";
import { clockOf } from "./moment-text";
import { strings } from "./strings";
import { baseStyles, settingsStyles, stateStyles } from "./studio-styles";
import type { HomeAssistant, PauseChange, ScheduledDisplay } from "./types";
import "./ods-choice-button";

const POPOVER_WIDTH = 270;

/** Pauses a display for a while, or says until when it is paused, and changes or ends that. */
@customElement("ods-display-pause")
export class OdsDisplayPause extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    stateStyles,
    css`
      :host {
        display: grid;
        gap: 8px;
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
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public save!: DisplaySave;
  /** Whether a picture waits for the display or is being sent, which a pause does not stop. */
  @property({ type: Boolean }) public isPictureOnItsWay = false;

  @query(".change, ods-choice-button") private button?: HTMLElement;

  /** What had the focus before the display was paused or resumed. */
  private lastFocus?: Element | null;

  protected willUpdate(changed: PropertyValues<this>): void {
    this.lastFocus = undefined;
    const before = changed.get("display");
    if (!before || Boolean(before.pause) === Boolean(this.display.pause)) {
      return;
    }
    this.lastFocus = this.shadowRoot?.activeElement;
  }

  /** The control that had the focus is gone with the old state. */
  protected updated(): void {
    if (this.lastFocus && !this.lastFocus.isConnected) this.button?.focus();
  }

  private change(change: PauseChange): void {
    if (!this.save.isSaving) emit(this, "pause-change", { change });
  }

  private pauseFor(event: OdsEvent<"choice-pick">): void {
    const minutes = event.detail.value as number | null;
    const replaces = this.display.pause;
    this.change({ type: "pause", minutes, replaces });
  }

  private resume(): void {
    this.change({ type: "resume" });
  }

  /** Pauses the display, or gives its pause another length. */
  private renderLengths(): TemplateResult {
    const text = strings.displays.pause;
    const isPaused = this.display.pause !== null;
    const heading = isPaused ? text.changePause : text.open;
    const help = isPaused
      ? text.fromNow
      : `${text.effect} ${text.mayArrive} ${text.limits}`;
    return html`
      <ods-choice-button
        .label=${isPaused ? text.change : text.open}
        .spoken=${`${heading}: ${this.display.name}`}
        .icon=${isPaused ? "mdi:timer-edit-outline" : "mdi:pause"}
        .heading=${heading}
        .help=${help}
        .choices=${pauseChoices(this.hass.language)}
        .width=${POPOVER_WIDTH}
        .disabled=${this.save.isSaving}
        @choice-pick=${this.pauseFor}
      ></ods-choice-button>
    `;
  }

  private renderPaused(): TemplateResult {
    const { resume } = strings.displays.pause;
    // With `disabled` it would lose the focus. A press while something is stored does nothing.
    return html`
      <button
        type="button"
        class="change"
        aria-label=${`${resume}: ${this.display.name}`}
        aria-disabled=${this.save.isSaving ? "true" : "false"}
        @click=${this.resume}
      >
        <ha-icon icon="mdi:play"></ha-icon>
        ${resume}
      </button>
      ${this.renderLengths()}
    `;
  }

  /** What a pause means, while there is one. */
  private renderEffect(): TemplateResult | typeof nothing {
    if (!this.display.pause) return nothing;
    const { effect, mayArrive } = strings.displays.pause;
    const text = this.isPictureOnItsWay ? `${effect} ${mayArrive}` : effect;
    return html`
      <p class="field-help">${text}</p>
    `;
  }

  private renderFailure(): TemplateResult | typeof nothing {
    const { failure } = this.save;
    if (!failure) return nothing;
    return html`
      <ha-alert alert-type="error">${failure}</ha-alert>
    `;
  }

  protected render(): TemplateResult {
    const isPaused = this.display.pause !== null;
    const text = pausedText(this.display, clockOf(this.hass));
    return html`
      <div class=${classMap({ state: true, marked: isPaused })}>
        <p role="status" .textContent=${text}></p>
        ${isPaused ? this.renderPaused() : this.renderLengths()}
      </div>
      ${this.renderEffect()} ${this.renderFailure()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-pause": OdsDisplayPause;
  }
}
