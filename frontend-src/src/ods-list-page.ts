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
import { entryLabel, lacksMove, picturesText } from "./display-lists";
import { hasAllRules } from "./display-rules";
import { NO_SAVE, type DisplaySave } from "./display-saves";
import {
  batteryWarning,
  canShow,
  choicesHelp,
  durationText,
  hasUsual,
  runningText,
  scheduleOf,
  usesList,
  withShortest,
} from "./display-schedules";
import { focusWhenDrawn, inputValue, isEnterInField } from "./dom";
import { emit } from "./events";
import { createId } from "./ids";
import {
  added,
  allowing,
  answersTo,
  asSaved,
  changesOf,
  hasNews,
  isAnyNew,
  isEdited,
  firstDraft,
  isFull,
  isNew,
  isPassedOver,
  listProblem,
  moved,
  newInterval,
  removed,
  replacesChange,
  rowChoices,
  rowProblems,
  sentList,
  TURN_UNITS,
  withNews,
  withoutOldInterval,
  withRow,
  withStored,
  type Answers,
  type DraftRow,
  type ListChanges,
  type ListDraft,
  type RowProblems,
  type TurnUnit,
} from "./list-draft";
import { clockOf } from "./moment-text";
import { MomentWatch } from "./moment-watch";
import { renderAlert, renderAnswer, renderHelp } from "./page-parts";
import { isAboutDashboard } from "./rule-draft";
import { entryIdsOf, hasAll } from "./schedule-changes";
import { strings } from "./strings";
import {
  baseStyles,
  chromeStyles,
  fieldStyles,
  pageStyles,
  settingsStyles,
  stateStyles,
} from "./studio-styles";
import type { Dashboard, HomeAssistant, ScheduledDisplay } from "./types";
import "./ods-settings-page";

/** The list that was given away to be stored last. */
interface SentList {
  changes: ListChanges;
  /** The entries that the display had then. */
  oldIds: string[];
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
      .time,
      .answers {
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
    if (!this.hasUpdated) {
      this.draft = firstDraft(this.display, this.dashboards);
    } else if (changed.has("display") || changed.has("save")) this.noteNews();
    this.draft = withoutOldInterval(this.draft, this.display);
  }

  protected updated(): void {
    const isUnsaved = isEdited(this.draft, this.display);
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

  /** Whether the display has the list as it was sent, also if no answer said so. */
  private get isStored(): boolean {
    const { sent, display } = this;
    return !!sent && hasAll(display, sent.changes, sent.oldIds);
  }

  private noteNews(): void {
    const { sent, display, dashboards, draft } = this;
    if (sent && this.isStored) {
      const { list = [] } = scheduleOf(display);
      this.draft = withStored(draft, list, sent.keys);
      return;
    }
    // One that got no answer may still be stored, so what is there now is not final.
    if (!sent || this.save.code) {
      this.draft = withNews(draft, display, dashboards);
    }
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

  /** The display with the shortest interval that it gets with the list. */
  private get asSaved(): ScheduledDisplay {
    return asSaved(this.draft, this.display);
  }

  private problemsOf(row: DraftRow): RowProblems {
    const { asSaved: display, dashboards, hass } = this;
    return rowProblems(row, display, dashboards, hass.language);
  }

  private get canSave(): boolean {
    const { draft, display, isCurrent } = this;
    const problems = draft.rows.map((row) => this.problemsOf(row));
    const isWrong = problems.some(({ dashboard, time }) => dashboard || time);
    const isComplete = !isWrong && !listProblem(draft);
    return isCurrent && isComplete && hasNews(draft, display);
  }

  private store(): void {
    if (!this.canSave || this.isSaving) return;
    const changes = changesOf(this.draft, this.display);
    if (!changes) return;
    this.sent = {
      changes,
      oldIds: entryIdsOf(this.display),
      keys: this.draft.rows.map(({ key }) => key),
    };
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

  /** Saving makes the display do that, in the same moment as it gets the list. */
  private allow(row: DraftRow, minutes: number): void {
    this.draft = allowing(this.draft, this.display, minutes);
    this.nextFocus = () => this.controlIn(row.key, "input");
  }

  private showFor(row: DraftRow, time: Answers["row"]): void {
    this.change(row, time);
    this.nextFocus = () => this.controlIn(row.key, "input");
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
    const { full } = strings.displays.list.page;
    if (isFull(this.draft)) return listProblem(this.draft) || full;
    const { display, dashboards } = this;
    const isAnyThere = dashboards.some((one) => canShow(display, one));
    return isAnyThere ? "" : choicesHelp(display, dashboards);
  }

  /** What is said of the last save. Once the list is another one, a refusal is over. */
  private get saveFailure(): string {
    const { save, sent, draft, display } = this;
    if (!sent || !save.failure) return "";
    if (!save.code) return strings.displays.rules.page.noAnswer;
    const changes = changesOf(draft, display);
    if (JSON.stringify(changes) !== JSON.stringify(sent.changes)) return "";
    const isOfNew = isAboutDashboard(save.code) && isAnyNew(changes?.list);
    const { oneRefused } = strings.displays.list.page;
    return isOfNew ? oneRefused(save.failure) : save.failure;
  }

  private renderDashboard(
    row: DraftRow,
    place: number,
    problem: string
  ): TemplateResult {
    const { display, dashboards, isSaving } = this;
    const choices = rowChoices(row, display, dashboards);
    const label = strings.displays.list.page.dashboard(place + 1);
    return html`
      <span class="box ${isSaving ? "disabled" : ""}">
        <select
          aria-label=${label}
          aria-invalid=${problem ? "true" : "false"}
          aria-describedby=${problem ? `dashboard-${row.key}` : nothing}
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
          aria-describedby=${problem ? `time-${row.key}` : nothing}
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
    const { stays, page } = strings.displays.list;
    const labels = { ...page.units, stays };
    return html`
      <span class="box unit ${row.unit} ${this.isSaving ? "disabled" : ""}">
        <select
          aria-label=${page.unit(name)}
          .disabled=${this.isSaving}
          @change=${(event: Event) =>
            this.change(row, { unit: inputValue(event) as TurnUnit })}
        >
          ${TURN_UNITS.map(
            (one) => html`
              <option value=${one} .selected=${live(one === row.unit)}>
                ${labels[one]}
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

  private answersTo({ key }: DraftRow): Answers | undefined {
    return answersTo(this.draft, key, this.asSaved);
  }

  /** What solves that a turn is too short. Nothing of it is stored before the list is saved. */
  private renderAnswers(
    row: DraftRow,
    name: string
  ): TemplateResult | typeof nothing {
    const { draft, asSaved: display, hass } = this;
    const answers = this.answersTo(row);
    if (!answers || this.isSaving) return nothing;
    const { interval, minutes, row: time } = answers;
    const { allowUpdates, showFor } = strings.displays.list;
    const longer = showFor(durationText(minutes, hass.language));
    const showLonger = renderAnswer(
      longer,
      () => this.showFor(row, time),
      `${name}: ${longer}`
    );
    if (interval === undefined) return showLonger;
    const allowed = allowUpdates(durationText(interval, hass.language));
    // It is the same for all rows, so only the first one warns.
    const isFirst = draft.rows.find((one) => this.answersTo(one)) === row;
    const faster = withShortest(display, interval);
    return html`
      <div class="answers">
        ${renderAnswer(
          allowed,
          () => this.allow(row, interval),
          `${name}: ${allowed}`
        )}
        ${showLonger}
      </div>
      ${renderHelp(isFirst ? batteryWarning(faster, hass.language) : "")}
    `;
  }

  /** What is missing for a dashboard that stays until a rule moves on. */
  private ruleHelp({ unit, dashboardId }: DraftRow): string {
    const { draft, display, dashboards } = this;
    const isStuck =
      unit === "stays" &&
      lacksMove(dashboardId, draft.rows, display, dashboards);
    if (!isStuck) return "";
    const { list, rules } = strings.displays;
    const { needsRule, addRuleLater } = list.page;
    const { too_many_rules: isFull } = rules.failures;
    return `${needsRule} ${hasAllRules(display) ? isFull : addRuleLater}`;
  }

  private renderRow(row: DraftRow, place: number): TemplateResult {
    const { display, dashboards } = this;
    const { list } = strings.displays;
    // With the number, because the same dashboard can be there twice.
    const label = entryLabel(row.dashboardId, display, dashboards);
    const name = `${place + 1}. ${label}`;
    const { dashboard, time } = this.problemsOf(row);
    const isUnseen = isPassedOver(row, display, dashboards);
    return html`
      <li data-key=${row.key}>
        ${this.renderDashboard(row, place, dashboard)}
        ${renderAlert("error", dashboard, `dashboard-${row.key}`)}
        <div class="time">
          ${this.renderAmount(row, name, time)} ${this.renderUnit(row, name)}
          ${this.renderButtons(row, place, name)}
        </div>
        ${renderHelp(isUnseen ? list.passedOver : "")}
        ${renderHelp(this.ruleHelp(row))}
        ${renderAlert("error", time, `time-${row.key}`)}
        ${this.renderAnswers(row, name)}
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
      ${renderHelp(problem ? "" : listProblem(this.draft))}
    `;
  }

  /** What the turns cost a battery, once every time is right. */
  private renderPictures(): TemplateResult | typeof nothing {
    const { draft, display, dashboards, hass } = this;
    const list = sentList(draft, display) ?? [];
    return renderHelp(picturesText(list, display, dashboards, hass.language));
  }

  /** What saving changes about how often the display is updated. */
  private renderInterval(): TemplateResult | typeof nothing {
    const { draft, display, hass } = this;
    const minutes = newInterval(draft, display);
    if (minutes === undefined) return nothing;
    // Beside the buttons of a row it is said for the interval that they offer.
    const isAsked = draft.rows.some((row) => this.answersTo(row));
    const warning = batteryWarning(this.asSaved, hass.language);
    const { allows } = strings.displays.list.page;
    return html`
      ${renderHelp(allows(durationText(minutes, hass.language)))}
      ${renderAlert("warning", isAsked ? "" : warning)}
    `;
  }

  /** What saving does beside storing the list, and what the list needs to go on. */
  private renderEffects(): TemplateResult {
    const { display, dashboards, hass } = this;
    const { list, message } = strings.displays;
    const { begins, endsRules, needsUpdates } = list.page;
    const isMessage = display.running?.kind === "message";
    const ends = isMessage ? message.endsWithSave : endsRules;
    const isBeginning = !usesList(display);
    const isUsualThere = hasUsual(display);
    const runs = runningText(display, dashboards, clockOf(hass)) !== "";
    // The first thing that a display shows turns the updates on.
    const isOff = isUsualThere && !scheduleOf(display).automatic;
    return html`
      ${renderHelp(isBeginning && isUsualThere ? begins : "")}
      ${renderHelp(isBeginning && runs ? ends : "")}
      ${renderHelp(isOff ? needsUpdates : "")}
    `;
  }

  protected render(): TemplateResult {
    const { list, rules } = strings.displays;
    const { display, draft, isCurrent } = this;
    const doesStay = draft.rows.some(({ unit }) => unit === "stays");
    const isReplacing = !this.isSaving && replacesChange(draft, display);
    return html`
      <ods-settings-page
        .back=${rules.page.back(display.name)}
        .heading=${isNew(draft) ? list.makeNew : list.edit}
        .canSave=${this.canSave}
        .isSaving=${this.isSaving}
        @page-save=${this.store}
      >
        ${renderAlert("warning", isReplacing ? list.page.changed : "")}
        <p class="field-help">
          ${doesStay ? list.page.helpStays : list.page.help}
        </p>
        <ol>
          ${repeat(
            draft.rows,
            ({ key }) => key,
            (row, place) => this.renderRow(row, place)
          )}
        </ol>
        ${this.renderAdd()} ${this.renderPictures()} ${this.renderInterval()}
        ${this.renderEffects()} ${renderAlert("error", this.saveFailure)}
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
