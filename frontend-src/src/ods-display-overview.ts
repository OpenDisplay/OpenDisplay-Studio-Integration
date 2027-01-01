import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { comingMoments, nextChangeText } from "./coming-changes";
import { pausedText } from "./display-pause";
import { shownText } from "./display-lists";
import { emit } from "./events";
import { attentionOf, lastUpdateOf, type Attention } from "./display-health";
import type { KeptPictures } from "./kept-pictures";
import { clockOf } from "./moment-text";
import { MomentWatch } from "./moment-watch";
import { baseStyles } from "./studio-styles";
import type {
  Dashboard,
  DisplayHealth,
  HomeAssistant,
  ScheduledDisplay,
} from "./types";
import "./ods-kept-picture";

/** One display in the list of all of them. A press opens everything about it. */
@customElement("ods-display-overview")
export class OdsDisplayOverview extends LitElement {
  static styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      button {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        padding: 12px 14px 12px 16px;
        border: 1px solid var(--studio-border);
        border-radius: 13px;
        background: var(--studio-surface);
        color: var(--studio-text);
        text-align: start;
      }
      button:hover {
        border-color: var(--studio-accent);
      }
      button:focus-visible {
        outline: 2px solid var(--studio-accent);
        outline-offset: 2px;
      }
      .text {
        flex: 1;
        display: grid;
        gap: 4px;
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: 12px;
        line-height: 1.45;
      }
      .name {
        font-size: 14px;
        font-weight: 700;
      }
      .shown {
        color: var(--studio-muted);
      }
      .next {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .states {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
      }
      .state {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        font-weight: 600;
      }
      .state ha-icon {
        --mdc-icon-size: 16px;
        width: 16px;
        height: 16px;
        color: var(--studio-muted);
      }
      .state.warning ha-icon {
        color: var(--warning-color);
      }
      .open {
        color: var(--studio-muted);
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public health?: DisplayHealth;
  @property({ attribute: false }) public pictures!: KeptPictures;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];

  @query("button") private button?: HTMLElement;

  public constructor() {
    super();
    new MomentWatch(this, () => [this.display], comingMoments);
  }

  public focus(options?: FocusOptions): void {
    this.button?.focus(options);
  }

  private open(): void {
    emit(this, "display-open", { deviceId: this.display.deviceId });
  }

  private renderState(
    { text, icon }: Attention,
    isWarning = false
  ): TemplateResult | typeof nothing {
    if (!text) return nothing;
    return html`
      <span class="state ${isWarning ? "warning" : ""}">
        <ha-icon icon=${icon}></ha-icon>
        ${text}
      </span>
    `;
  }

  private renderStates(reasons: Attention[]): TemplateResult {
    const paused = pausedText(this.display, clockOf(this.hass));
    return html`
      <span class="states">
        ${reasons.map((reason) => this.renderState(reason, true))}
        ${this.renderState({ text: paused, icon: "mdi:pause" })}
      </span>
    `;
  }

  protected render(): TemplateResult {
    const { display, dashboards } = this;
    const clock = clockOf(this.hass);
    const last = lastUpdateOf(display, this.health, clock);
    const reasons = attentionOf(display, this.health);
    const name = shownText(display, dashboards, clock);
    const next = nextChangeText(display, dashboards, clock);
    // Not again if a reason has the same words, such as "Weather (draft)".
    const isTold = reasons.some(({ text }) => text === name);
    const shown = [isTold ? "" : name, last.text, last.newer].filter(Boolean);
    return html`
      <button type="button" @click=${this.open}>
        <ods-kept-picture
          small
          aria-hidden="true"
          .hass=${this.hass}
          .deviceId=${display.deviceId}
          .pictures=${this.pictures}
          .picture=${last.picture}
        ></ods-kept-picture>
        <span class="text">
          <span class="name">${display.name}</span>
          <span class="shown">${shown.join(" · ")}</span>
          ${
            next
              ? html`
                  <span class="shown next" title=${next}>${next}</span>
                `
              : nothing
          }
          ${this.renderStates(reasons)}
        </span>
        <ha-icon class="open" icon="mdi:chevron-right"></ha-icon>
      </button>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-overview": OdsDisplayOverview;
  }
}
