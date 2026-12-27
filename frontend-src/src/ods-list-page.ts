import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { entryLabel } from "./display-lists";
import { NO_SAVE, type DisplaySave } from "./display-saves";
import {
  canShow,
  choicesHelp,
  hasUsual,
  runningText,
  scheduleOf,
  usesList,
} from "./display-schedules";
import { focusWhenDrawn, inputValue, isEnterInField } from "./dom";
import { emit } from "./events";
import { createId } from "./ids";
import {
  added,
  draftOf,
  hasNews,
  isAnyNew,
  isEdited,
  isFull,
  isPassedOver,
  listProblem,
  moved,
  newDraft,
  removed,
  replacesList,
  rowChoices,
  rowProblem,
  sentList,
  unitsOf,
  withNews,
  withRow,
  withStored,
  type DraftRow,
  type ListDraft,
  type TurnUnit,
} from "./list-draft";
import { clockOf } from "./moment-text";
import { MomentWatch } from "./moment-watch";
import { renderAlert, renderHelp } from "./page-parts";
import { isAboutDashboard } from "./rule-draft";
import { hasAll } from "./schedule-changes";
import { strings } from "./strings";
import {
  baseStyles,
  chromeStyles,
  fieldStyles,
  pageStyles,
  settingsStyles,
  stateStyles,
} from "./studio-styles";
import type {
  Dashboard,
  HomeAssistant,
  ScheduledDisplay,
  SentListEntry,
} from "./types";
import "./ods-settings-page";

/** The list that was given away to be stored last. */
interface SentList {
  changes: { list: SentListEntry[]; dashboardId: null };
  /** The rows that it was made of, in their order. */
  keys: string[];
}

type RowButton = "up" | "down" | "remove";

/** The page where the dashboards that take turns on a display are chosen. */
@customElement("ods-list-page")
export class OdsListPage extends LitElement {
  static styles = [
    baseStyles,
    chromeStyles,
    fieldStyles,
    settingsStyles,
    stateStyles,
    pageStyles,
    css`
      ol {
        display: grid;
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: grid;
        gap: 6px;
        min-width: 0;
        padding: 10px;
        border: 1px solid var(--studio-border);
        border-radius: 10px;
      }
      .time {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .amount {
        flex: 0 1 76px;
      }
      .unit {
        flex: 1 1 110px;
      }
      /* Its text is the longest. */
      .unit.stays {
        flex-basis: 200px;
      }
      .buttons {
        margin-inline-start: auto;
        white-space: nowrap;
      }
      .icon-button:disabled {
        opacity: 0.4;
      }
      .change {
        justify-self: start;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  /** As the backend told it last, without changes that are on their way. */
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];
  @property({ attribute: false }) public save: DisplaySave = NO_SAVE;
  /** Whether the news are of the connection of now. Older ones are no ground for a change. */
  @property({ type: Boolean }) public isCurrent = false;

  @state() private draft!: ListDraft;
  @state() private sent?: SentList;

  /** What was last told about unsaved input. */
  private wasUnsaved = false;
  /** The control that gets the focus once a row was added, moved or removed. */
  private nextFocus?: () => HTMLElement | null | undefined;
  private hadFocus = false;

  @query("ods-settings-page")
  private page!: HTMLElementTagNameMap["ods-settings-page"];

  public constructor() {
    super();
    new MomentWatch(this, () => [this.display]);
  }

  public focus(): void {
    void focusWhenDrawn(this.page);
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    this.hadFocus = Boolean(this.shadowRoot?.activeElement);
    if (!this.hasUpdated) this.draft = this.firstDraft();
    else if (changed.has("display") || changed.has("save")) this.noteNews();
  }

  protected updated(): void {
    const isUnsaved = isEdited(this.draft);
    if (isUnsaved !== this.wasUnsaved) {
      this.wasUnsaved = isUnsaved;
      emit(this, "unsaved-input", { part: "list", isUnsaved });
    }
    if (this.isStored && !this.save.isSaving && !isUnsaved) {
      emit(this, "page-stored");
      return;
    }
    this.keepFocus();
  }

  private firstDraft(): ListDraft {
    const { display, dashboards } = this;
    const { list } = scheduleOf(display);
    if (!list?.length) return newDraft(display, dashboards, createId());
    return draftOf(list, usesList(display));
  }

  /** Whether the display has the list as it was sent, also if no answer said so. */
  private get isStored(): boolean {
    return this.sent !== undefined && hasAll(this.display, this.sent.changes);
  }

  private noteNews(): void {
    const { sent, display, draft } = this;
    if (sent && this.isStored) {
      const { list = [] } = scheduleOf(display);
      this.draft = withStored(draft, list, sent.keys);
      return;
    }
    // One that got no answer may still be stored, so what is there now is not final.
    if (!sent || this.save.code) this.draft = withNews(draft, display);
  }

  /** A row that moved, or the last one that was left, takes the focus with it. */
  private keepFocus(): void {
    const target = this.nextFocus?.();
    this.nextFocus = undefined;
    if (target) target.focus();
    else if (this.hadFocus && !this.shadowRoot?.activeElement) this.focus();
  }

  private get isSaving(): boolean {
    return this.sent !== undefined && this.save.isSaving;
  }

  private problemOf(row: DraftRow): string {
    const { display, dashboards, hass } = this;
    return rowProblem(row, display, dashboards, hass.language);
  }

  private get canSave(): boolean {
    const { draft, display, isCurrent } = this;
    const isWrong = draft.rows.some((row) => this.problemOf(row) !== "");
    const isComplete = !isWrong && !listProblem(draft);
    return isCurrent && isComplete && hasNews(draft, display);
  }

  private store(): void {
    if (!this.canSave || this.isSaving) return;
    const list = sentList(this.draft, this.display);
    if (!list) return;
    // Somebody may just have chosen a single dashboard, so it always says that the list is used.
    const changes = { list, dashboardId: null };
    this.sent = { changes, keys: this.draft.rows.map(({ key }) => key) };
    emit(this, "schedule-change", { changes });
  }

  private onKey(event: KeyboardEvent): void {
    if (!isEnterInField(event)) return;
    // The page can be gone before the key is up, and another button has the focus then.
    event.preventDefault();
    this.store();
  }

  private change(
    row: DraftRow,
    change: Partial<Pick<DraftRow, "dashboardId" | "amount" | "unit">>
  ): void {
    this.draft = withRow(this.draft, row.key, change);
  }

  private controlIn(key: string | undefined, selector: string) {
    const rows = [...this.renderRoot.querySelectorAll("li")];
    const row = rows.find(({ dataset }) => dataset.key === key);
    return row?.querySelector<HTMLElement>(selector);
  }

  private add(): void {
    if (this.addProblem || this.isSaving) return;
    const key = createId();
    this.draft = added(this.draft, this.display, this.dashboards, key);
    this.nextFocus = () => this.controlIn(key, "select");
  }

  /** At an end of the list the button of the other direction is left. */
  private move(row: DraftRow, by: -1 | 1): void {
    const { key } = row;
    const [button, other] = by < 0 ? [".up", ".down"] : [".down", ".up"];
    this.draft = moved(this.draft, key, by);
    this.nextFocus = () =>
      this.controlIn(key, `${button}:not(:disabled)`) ??
      this.controlIn(key, other);
  }

  private removeRow(row: DraftRow): void {
    const { rows } = this.draft;
    const place = rows.indexOf(row);
    const next = rows[place + 1] ?? rows[place - 1];
    this.draft = removed(this.draft, row.key);
    this.nextFocus = () =>
      this.controlIn(next?.key, ".remove") ??
      this.renderRoot.querySelector<HTMLElement>("#add");
  }

  /** Why nothing can be added. */
  private get addProblem(): string {
    if (isFull(this.draft)) return strings.displays.list.page.full;
    const { display, dashboards } = this;
    const isAnyThere = dashboards.some((one) => canShow(display, one));
    return isAnyThere ? "" : choicesHelp(display, dashboards);
  }

  /** What is said of the last save. Once the list is another one, a refusal is over. */
  private get saveFailure(): string {
    const { save, sent, draft, display } = this;
    if (!sent || !save.failure) return "";
    if (!save.code) return strings.displays.rules.page.noAnswer;
    const list = sentList(draft, display);
    if (JSON.stringify(list) !== JSON.stringify(sent.changes.list)) return "";
    const isOfNew = isAboutDashboard(save.code) && isAnyNew(list);
    const { oneRefused } = strings.displays.list.page;
    return isOfNew ? oneRefused(save.failure) : save.failure;
  }

  private renderDashboard(row: DraftRow, place: number): TemplateResult {
    const { display, dashboards, isSaving } = this;
    const choices = rowChoices(row, display, dashboards);
    const label = strings.displays.list.page.dashboard(place + 1);
    return html`
      <span class="box ${isSaving ? "disabled" : ""}">
        <select
          aria-label=${label}
          .disabled=${isSaving}
          @change=${(event: Event) =>
            this.change(row, { dashboardId: inputValue(event) })}
        >
          ${choices.map(
            (choice) => html`
              <option
                value=${choice.value}
                .selected=${live(choice.value === row.dashboardId)}
              >
                ${choice.label}
              </option>
            `
          )}
        </select>
      </span>
    `;
  }

  private renderAmount(
    row: DraftRow,
    name: string,
    problem: string
  ): TemplateResult | typeof nothing {
    if (row.unit === "stays") return nothing;
    return html`
      <span class="box amount ${this.isSaving ? "disabled" : ""}">
        <input
          type="number"
          min="1"
          aria-label=${strings.displays.list.page.time(name)}
          aria-invalid=${problem ? "true" : "false"}
          aria-describedby=${problem ? `problem-${row.key}` : nothing}
          .value=${live(row.amount)}
          .readOnly=${this.isSaving}
          @input=${(event: Event) =>
            this.change(row, { amount: inputValue(event) })}
          @keydown=${this.onKey}
        />
      </span>
    `;
  }

  private renderUnit(row: DraftRow, name: string): TemplateResult {
    const { unit, units } = strings.displays.list.page;
    return html`
      <span class="box unit ${row.unit} ${this.isSaving ? "disabled" : ""}">
        <select
          aria-label=${unit(name)}
          .disabled=${this.isSaving}
          @change=${(event: Event) =>
            this.change(row, { unit: inputValue(event) as TurnUnit })}
        >
          ${unitsOf(row, this.draft).map(
            (one) => html`
              <option value=${one} .selected=${live(one === row.unit)}>
                ${units[one]}
              </option>
            `
          )}
        </select>
      </span>
    `;
  }

  private renderButton(
    kind: RowButton,
    icon: string,
    name: string,
    isOff: boolean,
    press: () => void
  ): TemplateResult {
    const label = strings.displays.list.page[kind](name);
    return html`
      <button
        type="button"
        class="icon-button ${kind}"
        aria-label=${label}
        title=${label}
        ?disabled=${isOff || this.isSaving}
        @click=${press}
      >
        <ha-icon icon=${icon}></ha-icon>
      </button>
    `;
  }

  private renderButtons(
    row: DraftRow,
    place: number,
    name: string
  ): TemplateResult {
    const isLast = place === this.draft.rows.length - 1;
    return html`
      <span class="buttons">
        ${this.renderButton("up", "mdi:arrow-up", name, place === 0, () =>
          this.move(row, -1)
        )}
        ${this.renderButton("down", "mdi:arrow-down", name, isLast, () =>
          this.move(row, 1)
        )}
        ${this.renderButton("remove", "mdi:close", name, false, () =>
          this.removeRow(row)
        )}
      </span>
    `;
  }

  private renderRow(row: DraftRow, place: number): TemplateResult {
    const { display, dashboards } = this;
    const { list } = strings.displays;
    const name = entryLabel(row.dashboardId, display, dashboards);
    const problem = this.problemOf(row);
    const isUnseen = isPassedOver(row, display, dashboards);
    return html`
      <li data-key=${row.key}>
        ${this.renderDashboard(row, place)}
        <div class="time">
          ${this.renderAmount(row, name, problem)} ${this.renderUnit(row, name)}
          ${this.renderButtons(row, place, name)}
        </div>
        ${renderHelp(isUnseen ? list.passedOver : "")}
        ${renderAlert("error", problem, `problem-${row.key}`)}
      </li>
    `;
  }

  private renderAdd(): TemplateResult {
    const problem = this.addProblem;
    return html`
      <button
        type="button"
        id="add"
        class="change"
        aria-disabled=${problem ? "true" : "false"}
        aria-describedby=${problem ? "add-problem" : nothing}
        @click=${this.add}
      >
        <ha-icon icon="mdi:plus"></ha-icon>
        ${strings.displays.list.page.add}
      </button>
      <p id="add-problem" class="field-help" ?hidden=${!problem}>${problem}</p>
      ${renderHelp(listProblem(this.draft))}
    `;
  }

  /** What saving does beside storing the list, and what the list needs to go on. */
  private renderEffects(): TemplateResult {
    const { display, dashboards, hass } = this;
    const { begins, endsRules, needsUpdates } = strings.displays.list.page;
    const isBeginning = !usesList(display);
    const isUsualThere = hasUsual(display);
    const runs = runningText(display, dashboards, clockOf(hass)) !== "";
    // The first thing that a display shows turns the updates on.
    const isOff = isUsualThere && !scheduleOf(display).automatic;
    return html`
      ${renderHelp(isBeginning && isUsualThere ? begins : "")}
      ${renderHelp(isBeginning && runs ? endsRules : "")}
      ${renderHelp(isOff ? needsUpdates : "")}
    `;
  }

  protected render(): TemplateResult {
    const { list, rules } = strings.displays;
    const { display, draft, isCurrent } = this;
    const isReplacing = !this.isSaving && replacesList(draft, display);
    return html`
      <ods-settings-page
        .back=${rules.page.back(display.name)}
        .heading=${draft.before.length > 0 ? list.edit : list.makeNew}
        .canSave=${this.canSave}
        .isSaving=${this.isSaving}
        @page-save=${this.store}
      >
        ${renderAlert("warning", isReplacing ? list.page.changed : "")}
        <p class="field-help">${list.page.help}</p>
        <ol>
          ${repeat(
            draft.rows,
            ({ key }) => key,
            (row, place) => this.renderRow(row, place)
          )}
        </ol>
        ${this.renderAdd()} ${this.renderEffects()}
        ${renderAlert("error", this.saveFailure)}
        ${renderAlert("warning", isCurrent ? "" : list.page.notConnected)}
      </ods-settings-page>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-list-page": OdsListPage;
  }
}
