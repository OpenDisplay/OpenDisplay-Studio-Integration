import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  comingMoments,
  comingToday,
  type ComingRow,
  type ComingToday,
} from "./coming-changes";
import { clockOf } from "./moment-text";
import { MomentWatch } from "./moment-watch";
import { renderHelp } from "./page-parts";
import { ShowAll } from "./show-all";
import { strings } from "./strings";
import { baseStyles, settingsStyles } from "./studio-styles";
import type { Dashboard, HomeAssistant, ScheduledDisplay } from "./types";

/** How many changes are there before the user asks for all. */
const FIRST = 3;

/** While only the button below it keeps the section there, because it has the focus. */
const EMPTY: ComingToday = { rows: [], nothing: "", help: "", isCut: false };

/** What a display shows later today, as far as that is known. Hidden if nobody knows. */
@customElement("ods-display-coming")
export class OdsDisplayComing extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: grid;
        justify-items: start;
        gap: 4px;
        min-width: 0;
        font-size: 12px;
        line-height: 1.45;
      }
      :host([hidden]) {
        display: none;
      }
      h3,
      p {
        margin: 0;
      }
      h3 {
        color: var(--studio-muted);
        font-size: 11px;
        font-weight: 400;
      }
      ul {
        display: grid;
        gap: 4px;
        min-width: 0;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .time {
        font-weight: 600;
      }
      .more {
        color: var(--studio-muted);
      }
      .text-button {
        padding: 6px 0;
        cursor: pointer;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];

  private readonly showAll = new ShowAll(this, FIRST);
  private today?: ComingToday;

  public constructor() {
    super();
    new MomentWatch(this, () => [this.display], comingMoments);
  }

  protected willUpdate(): void {
    const { display, dashboards, hass } = this;
    this.today = comingToday(display, dashboards, clockOf(hass));
    // An empty one would still take a gap in the page.
    this.hidden = !this.today && !this.showAll.hasFocus;
  }

  private renderRow({ time, what, more }: ComingRow): TemplateResult {
    return html`
      <li>
        <span class="time">${time}</span>
        ${what}
        <span class="more">${more}</span>
      </li>
    `;
  }

  private renderRows(rows: ComingRow[]): TemplateResult {
    const shown = rows.filter((_, place) => this.showAll.shows(place));
    return html`
      <ul aria-labelledby="title">
        ${shown.map((row) => this.renderRow(row))}
      </ul>
    `;
  }

  protected render(): TemplateResult | typeof nothing {
    if (this.hidden) return nothing;
    const { rows, nothing: nothingText, help, isCut } = this.today ?? EMPTY;
    const { title, mayBeMore } = strings.displays.coming;
    const isEndShown = this.showAll.shows(rows.length - 1);
    return html`
      <h3 id="title">${title}</h3>
      ${rows.length > 0 ? this.renderRows(rows) : nothing}
      ${
        nothingText
          ? html`
              <p>${nothingText}</p>
            `
          : nothing
      }
      ${this.showAll.renderButton(rows.length, title)}
      ${renderHelp(isCut && isEndShown ? mayBeMore : "")} ${renderHelp(help)}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-coming": OdsDisplayComing;
  }
}
