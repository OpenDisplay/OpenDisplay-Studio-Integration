import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  conditionFacts,
  lastUpdateOf,
  problemOf,
  type Fact,
} from "./display-health";
import type { KeptPictures } from "./kept-pictures";
import { dashboardOf, sendRow } from "./last-sends";
import { clockOf, momentText, type Clock } from "./moment-text";
import "./ods-kept-picture";
import { renderSendRow } from "./page-parts";
import { strings } from "./strings";
import { baseStyles, factStyles, sendStyles } from "./studio-styles";
import type {
  DisplayHealth,
  HomeAssistant,
  LastSend,
  ScheduledDisplay,
} from "./types";

/** What a display got last, what did not get there, and how it is. */
@customElement("ods-display-condition")
export class OdsDisplayCondition extends LitElement {
  static styles = [
    baseStyles,
    factStyles,
    sendStyles,
    css`
      :host {
        display: grid;
        gap: 10px;
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: 12px;
        line-height: 1.45;
      }
      h3,
      p {
        margin: 0;
      }
      .send {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 0 8px;
      }
      ha-icon {
        --mdc-icon-size: 16px;
        width: 16px;
        height: 16px;
        color: var(--warning-color);
      }
      ha-icon[icon="mdi:clock-outline"] {
        color: var(--studio-muted);
      }
      /* Short ones, so that two fit beside each other on a phone. */
      dl {
        grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr));
      }
      dd.marked {
        display: flex;
        align-items: center;
        gap: 4px;
        font-weight: 700;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  /** Unknown until Home Assistant told of it. */
  @property({ attribute: false }) public health?: DisplayHealth;
  @property({ attribute: false }) public pictures!: KeptPictures;

  private renderLastUpdate(clock: Clock): TemplateResult {
    const { lastUpdate, never, health } = strings.displays;
    const { picture, text, newer } = lastUpdateOf(
      this.display,
      this.health,
      clock
    );
    const told = text || `${lastUpdate}: ${never}`;
    if (!picture) {
      return html`
        <p>${told}</p>
      `;
    }
    const others = momentText(picture.changedByOthersAt, clock);
    return html`
      <ods-kept-picture
        .hass=${this.hass}
        .deviceId=${this.display.deviceId}
        .pictures=${this.pictures}
        .picture=${picture}
      ></ods-kept-picture>
      <div>
        <p>${told} · ${dashboardOf(picture)}</p>
        <p>${newer}</p>
        <p class="note">${others && health.changedByOthers(others)}</p>
      </div>
    `;
  }

  /** What waits or failed stands apart from what the display got. */
  private renderSend(
    send: LastSend | null | undefined,
    icon: string,
    clock: Clock
  ): TemplateResult | typeof nothing {
    if (!send) return nothing;
    return html`
      <div class="send">
        <ha-icon icon=${icon}></ha-icon>
        <div>${renderSendRow(sendRow(send, this.hass.states, clock))}</div>
      </div>
    `;
  }

  private renderFact({ label, value, icon }: Fact): TemplateResult {
    const mark = html`
      <ha-icon icon=${icon}></ha-icon>
    `;
    return html`
      <div>
        <dt>${label}</dt>
        <dd class=${icon ? "marked" : ""}>${icon ? mark : nothing} ${value}</dd>
      </div>
    `;
  }

  protected render(): TemplateResult {
    const { display, health } = this;
    const clock = clockOf(this.hass);
    const problem = problemOf(display, health);
    return html`
      <h3>${strings.displays.health.title}</h3>
      ${this.renderLastUpdate(clock)}
      ${this.renderSend(health?.waiting, "mdi:clock-outline", clock)}
      ${this.renderSend(problem, "mdi:image-broken-variant", clock)}
      <dl>
        ${conditionFacts(display, health, clock).map((fact) =>
          this.renderFact(fact)
        )}
      </dl>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-condition": OdsDisplayCondition;
  }
}
