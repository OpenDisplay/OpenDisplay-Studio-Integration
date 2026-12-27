import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  conditionFacts,
  lastUpdateText,
  problemOf,
  type Fact,
} from "./display-health";
import { dashboardOf, sendRow } from "./last-sends";
import { clockOf, momentText, type Clock } from "./moment-text";
import { strings } from "./strings";
import { baseStyles, factStyles } from "./studio-styles";
import type {
  DisplayHealth,
  HomeAssistant,
  LastPicture,
  LastSend,
  ScheduledDisplay,
} from "./types";
import "./ods-kept-picture";

/** What a display got last, what did not get there, and how it is. */
@customElement("ods-display-condition")
export class OdsDisplayCondition extends LitElement {
  static styles = [
    baseStyles,
    factStyles,
    css`
      :host {
        display: grid;
        gap: 10px;
        min-width: 0;
        font-size: 12px;
        line-height: 1.45;
      }
      h3,
      p,
      figure {
        margin: 0;
        overflow-wrap: anywhere;
      }
      h3 {
        font-size: 13px;
      }
      figure,
      .send {
        display: grid;
        gap: 4px;
        min-width: 0;
      }
      .send {
        grid-template-columns: auto minmax(0, 1fr);
        gap: 0 8px;
      }
      ha-icon {
        --mdc-icon-size: 16px;
        width: 16px;
        height: 16px;
        color: var(--studio-muted);
      }
      .problem ha-icon,
      dd ha-icon {
        color: var(--warning-color);
      }
      /* Short ones, so that two fit beside each other on a phone. */
      dl {
        grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr));
      }
      .note {
        color: var(--studio-muted);
        font-size: 11px;
      }
      dd.marked {
        display: flex;
        align-items: center;
        gap: 4px;
        font-weight: 700;
      }
      a {
        justify-self: start;
        color: var(--studio-accent);
        font-weight: 500;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  /** Unknown until Home Assistant told of it. */
  @property({ attribute: false }) public health?: DisplayHealth;

  private renderPicture(
    title: string,
    picture: LastPicture | null | undefined,
    clock: Clock
  ): TemplateResult | typeof nothing {
    if (!picture) return nothing;
    const { sends, health } = strings.displays;
    const others = momentText(picture.changedByOthersAt, clock);
    const isConfirmed = picture === this.health?.lastConfirmed;
    return html`
      <figure>
        <ods-kept-picture
          .hass=${this.hass}
          .deviceId=${this.display.deviceId}
          .picture=${picture}
        ></ods-kept-picture>
        <figcaption>
          <p class="note">${title}</p>
          <p>${momentText(picture.at, clock)} · ${dashboardOf(picture)}</p>
          <p class="note">${isConfirmed ? "" : sends.unconfirmed}</p>
          <p class="note">${others && health.changedByOthers(others)}</p>
        </figcaption>
      </figure>
    `;
  }

  /** Without a picture, what is known of the last update. */
  private renderPictures(clock: Clock): TemplateResult {
    const { display, health } = this;
    const { health: text, lastUpdate, never } = strings.displays;
    if (!health?.lastConfirmed && !health?.lastHandedOver) {
      const last = lastUpdateText(display, health, clock);
      return html`
        <p>${last || `${lastUpdate}: ${never}`}</p>
      `;
    }
    return html`
      ${this.renderPicture(text.sentPicture, health.lastHandedOver, clock)}
      ${this.renderPicture(text.confirmedPicture, health.lastConfirmed, clock)}
    `;
  }

  /** What waits or failed stands apart from what the display got. */
  private renderSend(
    send: LastSend | null | undefined,
    icon: string,
    clock: Clock
  ): TemplateResult | typeof nothing {
    if (!send) return nothing;
    const row = sendRow(send, this.hass.states, clock);
    const isProblem = send !== this.health?.waiting;
    return html`
      <div class="send ${isProblem ? "problem" : ""}">
        <ha-icon icon=${icon}></ha-icon>
        <div>
          <p>${row.time} · ${row.dashboard}</p>
          <p>${row.sentence}</p>
          <p class="note">${row.note}</p>
        </div>
      </div>
    `;
  }

  private renderFact({ label, value, icon }: Fact): TemplateResult {
    return html`
      <div>
        <dt>${label}</dt>
        <dd class=${icon ? "marked" : ""}>
          ${
            icon
              ? html`
                  <ha-icon icon=${icon}></ha-icon>
                `
              : nothing
          }
          ${value}
        </dd>
      </div>
    `;
  }

  protected render(): TemplateResult {
    const { display, health } = this;
    const { title, openDevice } = strings.displays.health;
    const clock = clockOf(this.hass);
    const problem = problemOf(display, health);
    return html`
      <h3>${title}</h3>
      ${this.renderPictures(clock)}
      ${this.renderSend(health?.waiting, "mdi:clock-outline", clock)}
      ${this.renderSend(problem, "mdi:image-broken-variant", clock)}
      <dl>
        ${conditionFacts(display, health, clock).map((fact) =>
          this.renderFact(fact)
        )}
      </dl>
      <a href="/config/devices/device/${display.deviceId}">${openDevice}</a>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-condition": OdsDisplayCondition;
  }
}
