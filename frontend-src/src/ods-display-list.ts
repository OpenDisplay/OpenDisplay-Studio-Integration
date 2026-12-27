import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { listRows, turnEnd, type ListRow } from "./display-lists";
import {
  choicesHelp,
  dashboardChoices,
  durationText,
  scheduleOf,
  shownInTurn,
  usesList,
} from "./display-schedules";
import { emit, type OdsEvent } from "./events";
import { clockOf } from "./moment-text";
import { MomentWatch } from "./moment-watch";
import { strings } from "./strings";
import {
  baseStyles,
  fieldStyles,
  settingsStyles,
  stateStyles,
} from "./studio-styles";
import type { Dashboard, HomeAssistant, ScheduledDisplay } from "./types";
import "./ods-choice-button";

/**
 * The dashboards that take turns on a display, and how one of them takes the place of all. Beside
 * a usual dashboard it only says that the list is kept, and brings it back.
 */
@customElement("ods-display-list")
export class OdsDisplayList extends LitElement {
  static styles = [
    baseStyles,
    fieldStyles,
    settingsStyles,
    stateStyles,
    css`
      :host {
        display: grid;
        justify-items: start;
        gap: 8px;
        min-width: 0;
      }
      ol {
        display: grid;
        gap: 6px;
        width: 100%;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 13px;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 2px 12px;
        padding: 8px 12px;
        border: 1px solid var(--studio-border);
        border-radius: 10px;
      }
      li[aria-current] {
        background: var(--studio-accent-soft);
      }
      .name {
        min-width: 0;
        overflow-wrap: anywhere;
        font-weight: 700;
      }
      .note {
        flex-basis: 100%;
      }
      p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];

  @query("ods-choice-button, .change") private control?: HTMLElement;
  /** The button that was pressed goes away, and the other one takes the focus. */
  private wasPressed = false;
  private shouldFocus = false;

  public constructor() {
    super();
    new MomentWatch(this, () => [this.display]);
  }

  /** A refusal brings the list back, or takes it away again. */
  protected willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get("display");
    if (!before || usesList(before) === usesList(this.display)) return;
    const { activeElement } = this.shadowRoot ?? {};
    this.shouldFocus = this.wasPressed || Boolean(activeElement);
    this.wasPressed = false;
  }

  protected updated(): void {
    if (!this.shouldFocus) return;
    this.shouldFocus = false;
    this.control?.focus();
  }

  private showOne(event: OdsEvent<"choice-pick">): void {
    event.stopPropagation();
    const dashboardId = String(event.detail.value);
    this.wasPressed = true;
    emit(this, "schedule-change", { changes: { dashboardId } });
  }

  private useAgain(): void {
    this.wasPressed = true;
    emit(this, "schedule-change", { changes: { dashboardId: null } });
  }

  private noteFor({ isTurn, canBeShown }: ListRow): string {
    const { turn, passedOver } = strings.displays.list;
    if (isTurn) return turn(turnEnd(this.display, clockOf(this.hass)));
    return canBeShown ? "" : passedOver;
  }

  private renderRow(row: ListRow): TemplateResult {
    const { stays } = strings.displays.list;
    const { language } = this.hass;
    const note = this.noteFor(row);
    return html`
      <li aria-current=${row.isTurn ? "true" : nothing}>
        <span class="name">${row.label}</span>
        <span>
          ${row.minutes === null ? stays : durationText(row.minutes, language)}
        </span>
        ${
          note
            ? html`
                <span class="note">${note}</span>
              `
            : nothing
        }
      </li>
    `;
  }

  private renderShowOne(): TemplateResult {
    const { showOne, showOneHelp } = strings.displays.list;
    const choices = dashboardChoices(this.display, this.dashboards);
    if (choices.length === 0) {
      return html`
        <p class="field-help">${choicesHelp(this.display, this.dashboards)}</p>
      `;
    }
    return html`
      <ods-choice-button
        .label=${showOne}
        .heading=${showOne}
        .help=${showOneHelp}
        .choices=${choices}
        icon="mdi:numeric-1-box-outline"
        @choice-pick=${this.showOne}
      ></ods-choice-button>
    `;
  }

  private renderKept(): TemplateResult {
    const { kept, useAgain } = strings.displays.list;
    return html`
      <p class="field-help">
        ${kept(scheduleOf(this.display).list?.length ?? 0)}
      </p>
      <button type="button" class="change" @click=${this.useAgain}>
        <ha-icon icon="mdi:playlist-play"></ha-icon>
        ${useAgain}
      </button>
    `;
  }

  protected render(): TemplateResult {
    if (!usesList(this.display)) return this.renderKept();
    const { list } = strings.displays;
    const rows = listRows(this.display, this.dashboards);
    const isAnyShown = shownInTurn(this.display, this.dashboards) > 0;
    const { automatic } = scheduleOf(this.display);
    const stopped = automatic ? "" : list.stopped;
    const help = isAnyShown ? stopped : list.noneShown;
    return html`
      <span class="field-label" id="title">${list.count(rows.length)}</span>
      <ol aria-labelledby="title">
        ${rows.map((row) => this.renderRow(row))}
      </ol>
      <p class="field-help" ?hidden=${!help}>${help}</p>
      ${this.renderShowOne()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-list": OdsDisplayList;
  }
}
