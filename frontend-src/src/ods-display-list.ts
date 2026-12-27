import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { listRows, picturesText, turnEnd, type ListRow } from "./display-lists";
import { hasAllRules, hasNextRule } from "./display-rules";
import {
  activeEntries,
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
import { renderHelp } from "./page-parts";
import { strings } from "./strings";
import {
  baseStyles,
  fieldStyles,
  settingsStyles,
  stateStyles,
} from "./studio-styles";
import type { Dashboard, HomeAssistant, ScheduledDisplay } from "./types";
import "./ods-choice-button";

/** Whether the list is in use, only kept beside a usual dashboard, or not there. */
const stateOf = (display: ScheduledDisplay): "used" | "kept" | "none" => {
  if (usesList(display)) return "used";
  return scheduleOf(display).list?.length ? "kept" : "none";
};

/**
 * The dashboards that take turns on a display, and how one of them takes the place of all. Beside
 * a usual dashboard it only says that the list is kept, and brings it back. Without a list it
 * leads to where one is made.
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
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .note {
        flex-basis: 100%;
      }
      .note .text-button {
        padding: 6px 0;
        font-size: inherit;
        text-decoration: underline;
        text-align: start;
        cursor: pointer;
      }
      p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];

  /** The first is the one that changes what is shown, if there is one. */
  @query("ods-choice-button, .change") private control?: HTMLElement;
  @query(".edit") private editButton?: HTMLElement;
  /** The button that was pressed goes away, and the one in its place takes the focus. */
  private wasPressed = false;
  private toFocus?: "control" | "editButton";

  public constructor() {
    super();
    new MomentWatch(this, () => [this.display]);
  }

  /** A refusal brings the list back, or takes it away again. */
  protected willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get("display");
    if (!before || stateOf(before) === stateOf(this.display)) return;
    const { activeElement } = this.shadowRoot ?? {};
    const isAtControl = this.wasPressed || activeElement;
    const isAtEdit = activeElement?.classList.contains("edit");
    if (isAtControl) this.toFocus = isAtEdit ? "editButton" : "control";
    this.wasPressed = false;
  }

  protected updated(): void {
    if (!this.toFocus) return;
    this[this.toFocus]?.focus();
    this.toFocus = undefined;
  }

  /** Where the page of the list was opened. */
  public async focusEdit(): Promise<void> {
    await this.updateComplete;
    this.editButton?.focus();
  }

  private edit(): void {
    emit(this, "list-edit");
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

  private addNextRule(): void {
    emit(this, "rule-add", { show: { move: "next" } });
  }

  private noteFor({ isTurn, canBeShown }: ListRow): string {
    const { turn, passedOver } = strings.displays.list;
    if (isTurn) return turn(turnEnd(this.display, clockOf(this.hass)));
    return canBeShown ? "" : passedOver;
  }

  /** What is missing where only a rule moves on. */
  private renderStuck(row: ListRow): TemplateResult | typeof nothing {
    const { display } = this;
    const isStuck = row.minutes === null && !hasNextRule(display);
    if (!isStuck || !row.canBeShown) return nothing;
    const { nothingMovesOn, addNextRule } = strings.displays.list;
    return html`
      <span class="note">
        ${nothingMovesOn}
        <button
          type="button"
          class="text-button"
          ?hidden=${hasAllRules(display)}
          @click=${this.addNextRule}
        >
          ${addNextRule}
        </button>
      </span>
    `;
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
        ${this.renderStuck(row)}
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

  private renderEdit(icon: string, label: string): TemplateResult {
    return html`
      <button type="button" class="change edit" @click=${this.edit}>
        <ha-icon icon=${icon}></ha-icon>
        ${label}
      </button>
    `;
  }

  private renderKept(): TemplateResult {
    const { kept, useAgain, edit } = strings.displays.list;
    return html`
      <p class="field-help">
        ${kept(scheduleOf(this.display).list?.length ?? 0)}
      </p>
      <div class="actions">
        <button type="button" class="change" @click=${this.useAgain}>
          <ha-icon icon="mdi:playlist-play"></ha-icon>
          ${useAgain}
        </button>
        ${this.renderEdit("mdi:pencil-outline", edit)}
      </div>
    `;
  }

  protected render(): TemplateResult {
    const { list } = strings.displays;
    const state = stateOf(this.display);
    if (state === "kept") return this.renderKept();
    if (state === "none") {
      return this.renderEdit("mdi:playlist-plus", list.makeNew);
    }
    const { display, dashboards, hass } = this;
    const rows = listRows(display, dashboards);
    const entries = activeEntries(display);
    const pictures = picturesText(entries, display, dashboards, hass.language);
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
      ${renderHelp(automatic ? pictures : "")}
      <div class="actions">
        ${this.renderShowOne()}
        ${this.renderEdit("mdi:pencil-outline", list.edit)}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-display-list": OdsDisplayList;
  }
}
