import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { BatteryMarkSaves } from "./battery-mark-saves";
import { needingAttention } from "./display-health";
import { DisplayWatch } from "./display-watch";
import { fits, hasUsual } from "./display-schedules";
import { hasAllRules } from "./display-rules";
import { focusedElement, focusOnce } from "./dom";
import type { OdsEvent, OdsEventMap } from "./events";
import { hasNoFocus } from "./floating-part";
import type { GuideNews } from "./guide-session";
import { HealthWatch } from "./health-watch";
import { createId } from "./ids";
import { INTEGRATIONS_PAGE } from "./integrations-page";
import { KeptPictures } from "./kept-pictures";
import { MarginSaves } from "./margin-saves";
import "./ods-display-details";
import "./ods-display-overview";
import "./ods-list-page";
import "./ods-rule-page";
import { PauseSaves } from "./pause-saves";
import { newRule } from "./rule-draft";
import { RuleSaves } from "./rule-saves";
import { ScheduleChanges } from "./schedule-changes";
import { buttonTrigger } from "./rule-triggers";
import { strings } from "./strings";
import { baseStyles, settingsStyles } from "./studio-styles";
import type {
  Dashboard,
  DisplayRule,
  DisplaysNews,
  HomeAssistant,
  AreaStart,
  ScheduledDisplay,
} from "./types";

/** The page of a rule. `start` is there if that is new. */
interface OpenedRule {
  part: "rule";
  id: string;
  start?: DisplayRule;
}

/** The page that is open in place of the details. */
type OpenedPage = (OpenedRule | { part: "list" }) & { hasSent?: boolean };

/** A list of all displays, and everything about the one that is open. */
@customElement("ods-settings-displays")
export class OdsSettingsDisplays extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: grid;
        gap: 14px;
      }
      .list {
        display: grid;
        gap: 10px;
        max-width: 720px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .notice:focus {
        outline: 0;
      }
      .back {
        display: inline-flex;
        align-items: center;
        justify-self: start;
        gap: 4px;
        min-height: 34px;
        padding: 0 8px 0 0;
        font-size: 13px;
      }
      p {
        margin: 0;
        color: var(--studio-muted);
        font-size: 13px;
        overflow-wrap: anywhere;
      }
      ha-alert p {
        margin-bottom: 8px;
        color: inherit;
      }
      a {
        color: var(--studio-accent);
        font-weight: 500;
      }
    `,
  ];

  @property({ attribute: false }) public hass?: HomeAssistant;
  @property({ attribute: false }) public dashboards: Dashboard[] = [];
  /** The display that is open at first, if any. A later change of it does nothing. */
  @property({ attribute: false }) public firstDeviceId = "";
  /** The touch area for which a new rule is made, until it is clear for which display. */
  @property({ attribute: false }) public area?: AreaStart;
  /** Says in the page what became of a change after the tab was left. */
  @property({ attribute: false }) public tell?: (news: GuideNews) => void;

  /** Something that a display changes about its pictures is another now, so they are old. */
  @property({ attribute: false }) public picturesOutdated?: (
    deviceId: string
  ) => void;

  /** The display whose details are open instead of the list. */
  @state() private openedId = "";
  /** What happened to the display that was open, if it went away by itself. */
  @state() private notice = "";
  @query("ods-display-details")
  private details?: HTMLElementTagNameMap["ods-display-details"];

  /** The page that is open in place of the details. */
  @state() private openedPage?: OpenedPage;
  @query("ods-rule-page, ods-list-page")
  private page?: HTMLElementTagNameMap["ods-rule-page" | "ods-list-page"];
  /** The page that was just left. The button that opened it gets the focus. */
  private leftPage?: OpenedPage;

  /** With a single display its details are all there is, until another one was there. */
  private hasList = false;
  private openedName = "";
  /** The display that was open last. Its row gets the focus. */
  private lastId = "";
  /** The parts of the open details with input that would be lost. */
  private readonly unsaved = new Set<string>();
  /** The user went to the other level, so the focus has to follow. */
  private hasMoved = false;
  private hadFocus = false;
  private notedNews?: DisplaysNews;

  private readonly watch = new DisplayWatch(this);
  private readonly health = new HealthWatch(this);
  private readonly pictures = new KeptPictures();
  /** The IDs as they stand in the list. New news mark a row, but do not move it. */
  private order: string[] = [];
  /** Whether it was made with all readings. Until then it is made once more. */
  private isOrderFinal = false;
  private readonly changes = new ScheduleChanges(() => this.requestUpdate());
  private readonly marginSaves = new MarginSaves(() => this.requestUpdate());
  private readonly markSaves = new BatteryMarkSaves(() => this.requestUpdate());
  private readonly pauseSaves = new PauseSaves(() => this.requestUpdate());
  private readonly ruleSaves = new RuleSaves(() => this.requestUpdate());

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKeyDown);
  }

  disconnectedCallback(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    super.disconnectedCallback();
  }

  protected willUpdate(): void {
    this.noteNews();
    if (!this.hasUpdated && this.firstDeviceId) this.enter(this.firstDeviceId);
    if (this.watch.news) this.chooseLevel(this.watch.news);
    this.noteOrder();
    this.hadFocus = Boolean(this.shadowRoot?.activeElement);
  }

  /** For a touch area. If several displays can show it, the list asks for one. */
  private chooseDisplay(displays: ScheduledDisplay[]): void {
    if (!this.area) return;
    const { noDisplay, whichDisplay } = strings.touch;
    const [first, ...others] = this.withArea(displays);
    this.notice = first ? whichDisplay : noDisplay;
    if (first && others.length === 0) this.addAreaRule(first, this.area);
    if (!first) this.area = undefined;
  }

  /** Those that can show the touch area for which a rule is made, or all without one. */
  private withArea(displays: ScheduledDisplay[]): ScheduledDisplay[] {
    const { area } = this;
    if (!area) return displays;
    return displays.filter(
      (one) => one.touchEntityId && fits(area.dashboard, one)
    );
  }

  private addAreaRule(display: ScheduledDisplay, { name }: AreaStart): void {
    const { deviceId, touchEntityId: entityId = "" } = display;
    this.area = undefined;
    this.enter(deviceId);
    // The details say why it can have no rule.
    if (!hasUsual(display) || hasAllRules(display)) return;
    const trigger = buttonTrigger({ entityId, pressType: name });
    this.addRule(display, { trigger });
  }

  /** Only when the tab opens and when a display comes or goes. */
  private noteOrder(): void {
    const { displays } = this.watch.news ?? {};
    const { readings, isRefused } = this.health;
    if (!displays) return;
    const isKnown =
      isRefused || displays.every(({ deviceId }) => readings.has(deviceId));
    const isSame =
      displays.length === this.order.length &&
      displays.every(({ deviceId }) => this.order.includes(deviceId));
    if (isSame && (this.isOrderFinal || !isKnown)) return;
    this.isOrderFinal = isKnown;
    const first = needingAttention(displays, readings);
    const ordered = new Set([...first, ...displays]);
    this.order = [...ordered].map(({ deviceId }) => deviceId);
  }

  /** Each news once. Old ones say nothing about a command that failed after them. */
  private noteNews(): void {
    const { news } = this.watch;
    if (!news || news === this.notedNews) return;
    this.notedNews = news;
    const { displays } = news;
    this.changes.noteDisplays(displays);
    this.marginSaves.noteDisplays(displays);
    this.markSaves.noteDisplays(displays);
    this.pauseSaves.noteDisplays(displays);
    this.ruleSaves.noteDisplays(displays);
  }

  protected updated(): void {
    if (this.leftPage && this.details) {
      const { leftPage, details } = this;
      if (leftPage.part === "list") void details.focusList();
      else void details.focusRule(leftPage.id, leftPage.start !== undefined);
      this.leftPage = undefined;
      return;
    }
    const isLost = this.hadFocus && !this.shadowRoot?.activeElement;
    if (!this.hasMoved && !isLost) return;
    const target = this.focusTarget();
    // The displays may not be there yet.
    if (!target) return;
    this.hasMoved = false;
    void this.moveFocus(target);
  }

  /** Opens the only display, and leaves one that is gone. */
  private chooseLevel({ displays, error }: DisplaysNews): void {
    this.chooseDisplay(displays);
    const opened = displays.find(({ deviceId }) => deviceId === this.openedId);
    if (opened) this.openedName = opened.name;
    if (error) {
      this.openedPage = undefined;
      this.noteLoss();
      return;
    }
    this.hasList ||= displays.length > 1;
    if (this.openedId && !opened) this.leaveGone();
    const [first] = displays;
    if (first && !this.hasList && !this.openedId) {
      this.openedId = first.deviceId;
      this.openedName = first.name;
    }
  }

  /** The details are gone while the file cannot be read, and their input with them. */
  private noteLoss(): void {
    if (this.unsaved.size === 0) return;
    this.unsaved.clear();
    this.notice = strings.displays.lost(this.openedName);
  }

  private leaveGone(): void {
    const { gone, goneUnsaved } = strings.displays;
    const text = this.unsaved.size > 0 ? goneUnsaved : gone;
    this.notice = this.openedName && text(this.openedName);
    this.openedId = "";
    this.openedName = "";
    this.openedPage = undefined;
    this.unsaved.clear();
  }

  private enter(deviceId: string): void {
    this.notice = "";
    this.openedId = deviceId;
    this.lastId = deviceId;
    this.hasMoved = true;
  }

  private onOpen(event: OdsEvent<"display-open">): void {
    const { deviceId } = event.detail;
    const display = this.watch.find(deviceId);
    if (this.area && display) this.addAreaRule(display, this.area);
    else this.enter(deviceId);
  }

  private onUnsaved(event: OdsEvent<"unsaved-input">): void {
    const { part, isUnsaved } = event.detail;
    if (isUnsaved) this.unsaved.add(part);
    else this.unsaved.delete(part);
  }

  /** Whether the user can go somewhere else, or wants to although something is not saved. */
  public mayLeave(): boolean {
    return this.mayLose([...this.unsaved]);
  }

  /** Asks if there are parts whose input is not stored. */
  private mayLose(parts: string[]): boolean {
    if (parts.length === 0) return true;
    const isOnItsWay = parts.every(
      (part) => part === this.openedPage?.part && this.isSaving
    );
    const { leave, leaveSaving } = strings.displays;
    return window.confirm(isOnItsWay ? leaveSaving : leave(this.openedName));
  }

  /** Whether what was edited on the open page is on its way. */
  private get isSaving(): boolean {
    const { openedPage, openedId, ruleSaves, changes } = this;
    if (!openedPage?.hasSent) return false;
    return openedPage.part === "list"
      ? changes.listSaveOf(openedId).isSaving
      : ruleSaves.ofRule(openedId, openedPage.id).isSaving;
  }

  private onEditRule(event: OdsEvent<"rule-edit">): void {
    this.openPage({ part: "rule", id: event.detail.ruleId });
  }

  /** It has its ID from the start, so that sending it twice never makes two. */
  private addRule(
    display: ScheduledDisplay,
    given: OdsEventMap["rule-add"]
  ): void {
    const start = newRule(createId(), display, this.dashboards, given);
    this.openPage({ part: "rule", id: start.id, start });
  }

  private onEditList(): void {
    this.openPage({ part: "list" });
  }

  private openPage(page: OpenedPage): void {
    this.notice = "";
    this.openedPage = page;
    this.hasMoved = true;
  }

  /** The details behind the page keep what was typed there. */
  private leavePage(): void {
    const mine = [...this.unsaved].filter(
      (part) => part === this.openedPage?.part
    );
    if (this.mayLose(mine)) this.closePage();
  }

  private closePage(): void {
    if (!this.openedPage) return;
    const page = this.openedPage;
    // The page can close by itself while the user is somewhere else.
    const isHere = this.shadowRoot?.activeElement || hasNoFocus();
    if (isHere) this.leftPage = page;
    this.openedPage = undefined;
    this.unsaved.delete(page.part);
    if (!page.hasSent) return;
    // Nobody saw the others, and the user gave up only this one.
    if (page.part === "rule") {
      this.ruleSaves.forgetFailure(this.openedId, page.id);
    } else if (this.changes.listSaveOf(this.openedId).failure) {
      this.changes.forgetFailure(this.openedId);
    }
  }

  private goBack(): void {
    if (!this.mayLeave()) return;
    // They are about pixels that the user gave up, or rules that may be gone.
    this.marginSaves.forgetFailure(this.openedId);
    this.ruleSaves.forgetFailure(this.openedId);
    this.unsaved.clear();
    this.notice = "";
    this.openedId = "";
    this.hasMoved = true;
  }

  /** What is open inside keeps its Escape to itself. */
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const isHere = event.composedPath().includes(this) || hasNoFocus();
    const isUnused =
      !event.defaultPrevented && !event.repeat && !event.isComposing;
    if (event.key !== "Escape" || !isHere || !isUnused) return;
    const hasLevelAbove = this.openedPage !== undefined || this.hasList;
    if (!this.openedId || !hasLevelAbove) return;
    // A field stores what was typed once it loses the focus.
    const focused = focusedElement();
    focused?.blur();
    if (this.openedPage) {
      this.leavePage();
      if (this.openedPage) focused?.focus();
      return;
    }
    this.goBack();
    if (this.openedId) focused?.focus();
  };

  /** The details, what happened to them, or the row that was open. */
  private focusTarget(): LitElement | HTMLElement | undefined {
    if (this.page) return this.page;
    if (this.details) return this.details;
    const root = this.shadowRoot;
    const notice = root?.querySelector<HTMLElement>(".notice");
    if (notice) return notice;
    const rows = [...(root?.querySelectorAll("ods-display-overview") ?? [])];
    const last = rows.find(({ display }) => display.deviceId === this.lastId);
    return last ?? rows[0];
  }

  private async moveFocus(target: LitElement | HTMLElement): Promise<void> {
    if (!(target instanceof LitElement)) {
      focusOnce(target);
      return;
    }
    await target.updateComplete;
    // The way back is above the title.
    const start = this.shadowRoot?.querySelector(".back") ?? target;
    start.scrollIntoView({ block: "nearest" });
    target.focus();
  }

  private async onChange(
    display: ScheduledDisplay,
    event: OdsEvent<"schedule-change">
  ): Promise<void> {
    const { hass, changes } = this;
    if (!hass) return;
    const failure = await changes.send(hass, display, event.detail.changes);
    this.tellIfLeft(display, failure, changes);
  }

  /** From the page of the list, which says itself what became of it. */
  private async onListSave(
    display: ScheduledDisplay,
    event: OdsEvent<"schedule-change">
  ): Promise<void> {
    const { hass, changes, openedPage } = this;
    if (!hass || !openedPage) return;
    openedPage.hasSent = true;
    const failure = await changes.send(hass, display, event.detail.changes);
    if (!failure) this.closeIfOpen(openedPage);
    this.tellIfLeft(display, failure, changes);
  }

  /** After a save. Meanwhile the user can have left the page, or opened it again. */
  private closeIfOpen(page: OpenedPage | undefined): void {
    if (page !== undefined && page === this.openedPage) this.closePage();
  }

  private async onMarginsSave(
    display: ScheduledDisplay,
    event: OdsEvent<"margins-save">
  ): Promise<void> {
    const { hass, marginSaves } = this;
    if (!hass) return;
    const { deviceId } = display;
    const { margins } = event.detail;
    const failure = await marginSaves.send(hass, deviceId, margins);
    // Without an answer they may be stored, so the pictures may be old as well.
    this.picturesOutdated?.(deviceId);
    this.tellIfLeft(display, failure, marginSaves);
  }

  private async onBatteryMarkChange(
    display: ScheduledDisplay,
    event: OdsEvent<"battery-mark-change">
  ): Promise<void> {
    const { hass, markSaves } = this;
    if (!hass) return;
    const { deviceId } = display;
    const failure = await markSaves.send(hass, deviceId, event.detail.shown);
    this.picturesOutdated?.(deviceId);
    this.tellIfLeft(display, failure, markSaves);
  }

  private async onPauseChange(
    display: ScheduledDisplay,
    event: OdsEvent<"pause-change">
  ): Promise<void> {
    const { hass, pauseSaves } = this;
    if (!hass) return;
    const { change } = event.detail;
    const failure = await pauseSaves.send(hass, display.deviceId, change);
    this.tellIfLeft(display, failure, pauseSaves);
  }

  /** From the list of the rules, or from the page of one. */
  private async onRuleChange(
    display: ScheduledDisplay,
    event: OdsEvent<"rule-change">
  ): Promise<void> {
    const { hass, ruleSaves, openedPage } = this;
    if (!hass) return;
    // A new change in the list takes the place of what is said there.
    if (openedPage) openedPage.hasSent = true;
    else ruleSaves.forgetFailure(display.deviceId);
    const { change } = event.detail;
    const failure = await ruleSaves.send(hass, display.deviceId, change);
    if (!failure) this.closeIfOpen(openedPage);
    this.tellIfLeft(display, failure, ruleSaves);
  }

  /** The details say it as long as they are there. What the page told is not said there again. */
  private tellIfLeft(
    display: ScheduledDisplay,
    failure: string,
    saves: { forgetFailure: (deviceId: string) => void }
  ): void {
    const isOpen = this.isConnected && this.openedId === display.deviceId;
    if (!failure || isOpen) return;
    const text = strings.displays.about(display.name, failure);
    this.tell?.({ type: "warning", text });
    saves.forgetFailure(display.deviceId);
  }

  private renderRefused(): TemplateResult | typeof nothing {
    const isOld = [this.watch, this.health].some(
      ({ news, isCurrent, isRefused }) => isRefused || (news && !isCurrent)
    );
    if (!isOld) return nothing;
    return html`
      <ha-alert alert-type="warning">${strings.displays.loadFailed}</ha-alert>
    `;
  }

  private renderNone(): TemplateResult {
    return html`
      <ha-alert alert-type="info">
        <p>${strings.displays.none}</p>
        <a href=${INTEGRATIONS_PAGE}>${strings.displays.openIntegrations}</a>
      </ha-alert>
    `;
  }

  /** A display with the changes that are on their way. */
  private asShown(display: ScheduledDisplay): ScheduledDisplay {
    const changed = this.markSaves.applyTo(this.changes.applyTo(display));
    return this.ruleSaves.applyTo(changed);
  }

  private renderNotice(): TemplateResult | typeof nothing {
    if (!this.notice) return nothing;
    return html`
      <ha-alert class="notice" alert-type="warning">${this.notice}</ha-alert>
    `;
  }

  private renderBack(): TemplateResult {
    return html`
      <button type="button" class="text-button back" @click=${this.goBack}>
        <ha-icon icon="mdi:chevron-left"></ha-icon>
        ${strings.displays.back}
      </button>
    `;
  }

  private renderRow(display: ScheduledDisplay): TemplateResult {
    return html`
      <li>
        <ods-display-overview
          .hass=${this.hass}
          .display=${this.asShown(display)}
          .health=${this.health.readings.get(display.deviceId)}
          .pictures=${this.pictures}
          .dashboards=${this.dashboards}
          @display-open=${this.onOpen}
        ></ods-display-overview>
      </li>
    `;
  }

  private renderDetails(display: ScheduledDisplay): TemplateResult {
    const arePausesLost = Boolean(this.watch.news?.pausesError);
    const pauseSave = this.pauseSaves.of(display.deviceId);
    const { displays = [] } = this.watch.news ?? {};
    const details = html`
      <ods-display-details
        ?hidden=${this.openedPage !== undefined}
        data-display=${display.deviceId}
        .hass=${this.hass}
        .display=${this.asShown(display)}
        .others=${displays.filter((one) => one !== display)}
        .health=${this.health.readings.get(display.deviceId)}
        .pictures=${this.pictures}
        .dashboards=${this.dashboards}
        .tell=${this.tell}
        .failure=${this.changes.failureOf(display.deviceId)}
        .marginSave=${this.marginSaves.of(display.deviceId)}
        .markFailure=${this.markSaves.of(display.deviceId).failure}
        .pauseSave=${arePausesLost ? undefined : pauseSave}
        .ruleSave=${this.ruleSaves.of(display.deviceId)}
        @unsaved-input=${this.onUnsaved}
        @rule-change=${(event: OdsEvent<"rule-change">) =>
          this.onRuleChange(display, event)}
        @rule-edit=${this.onEditRule}
        @list-edit=${this.onEditList}
        @rule-add=${(event: OdsEvent<"rule-add">) =>
          this.addRule(display, event.detail)}
        @pause-change=${(event: OdsEvent<"pause-change">) =>
          this.onPauseChange(display, event)}
        @battery-mark-change=${(event: OdsEvent<"battery-mark-change">) =>
          this.onBatteryMarkChange(display, event)}
        @margins-save=${(event: OdsEvent<"margins-save">) =>
          this.onMarginsSave(display, event)}
        @schedule-change=${(event: OdsEvent<"schedule-change">) =>
          this.onChange(display, event)}
      ></ods-display-details>
    `;
    return html`
      ${this.hasList && !this.openedPage ? this.renderBack() : nothing}
      ${keyed(display.deviceId, details)} ${this.renderPage(display)}
    `;
  }

  private renderPage(
    display: ScheduledDisplay
  ): TemplateResult | typeof nothing {
    if (!this.openedPage) return nothing;
    return this.openedPage.part === "list"
      ? this.renderListPage(display)
      : this.renderRulePage(display, this.openedPage);
  }

  /** It compares with what is stored, so it does not see what is on its way. */
  private renderListPage(display: ScheduledDisplay): TemplateResult {
    return html`
      <ods-list-page
        .hass=${this.hass}
        .display=${display}
        .dashboards=${this.dashboards}
        .isCurrent=${this.watch.isCurrent}
        .save=${this.changes.listSaveOf(display.deviceId)}
        @unsaved-input=${this.onUnsaved}
        @schedule-change=${(event: OdsEvent<"schedule-change">) =>
          this.onListSave(display, event)}
        @page-stored=${this.closePage}
        @page-leave=${this.leavePage}
      ></ods-list-page>
    `;
  }

  private renderRulePage(
    display: ScheduledDisplay,
    { id, start }: OpenedRule
  ): TemplateResult {
    return html`
      <ods-rule-page
        .hass=${this.hass}
        .display=${this.asShown(display)}
        .dashboards=${this.dashboards}
        .ruleId=${id}
        .start=${start}
        .save=${this.ruleSaves.ofRule(display.deviceId, id)}
        @unsaved-input=${this.onUnsaved}
        @rule-change=${(event: OdsEvent<"rule-change">) =>
          this.onRuleChange(display, event)}
        @page-stored=${this.closePage}
        @page-leave=${this.leavePage}
      ></ods-rule-page>
    `;
  }

  /** The displays themselves are fine, so this stands beside them. */
  private renderPausesLost(): TemplateResult | typeof nothing {
    if (!this.watch.news?.pausesError) return nothing;
    return html`
      <ha-alert alert-type="error">
        ${strings.displays.pausesUnreadable}
      </ha-alert>
    `;
  }

  private renderDisplays(): TemplateResult {
    const { news, isRefused } = this.watch;
    if (!news) {
      return html`
        <p role="status">${isRefused ? nothing : strings.displays.loading}</p>
      `;
    }
    if (news.error) {
      return html`
        <ha-alert alert-type="error">${strings.displays.unreadable}</ha-alert>
      `;
    }
    if (news.displays.length === 0) {
      // The line about those that were never reached says it better.
      const isNone = !this.health.news?.neverReached.length;
      return isNone ? this.renderNone() : html``;
    }
    const opened = news.displays.find(
      ({ deviceId }) => deviceId === this.openedId
    );
    if (opened) return this.renderDetails(opened);
    return this.renderList(this.withArea(news.displays));
  }

  private renderList(displays: ScheduledDisplay[]): TemplateResult {
    const rows = this.order.flatMap(
      (id) => displays.find(({ deviceId }) => deviceId === id) ?? []
    );
    return html`
      <ul class="list">
        ${repeat(
          rows,
          ({ deviceId }) => deviceId,
          (display) => this.renderRow(display)
        )}
      </ul>
    `;
  }

  /** One of several displays, and a page of one, stand alone. */
  private renderNeverReached(): TemplateResult | typeof nothing {
    const names = this.health.news?.neverReached ?? [];
    const isAlone = this.openedId && (this.hasList || this.openedPage);
    if (names.length === 0 || isAlone) return nothing;
    const { health, openIntegrations } = strings.displays;
    return html`
      <p>
        ${health.neverReached(names.join(", "))}.
        <a href=${INTEGRATIONS_PAGE}>${openIntegrations}</a>
      </p>
    `;
  }

  protected render(): TemplateResult {
    return html`
      ${this.renderRefused()} ${this.renderPausesLost()} ${this.renderNotice()}
      ${this.renderDisplays()} ${this.renderNeverReached()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-settings-displays": OdsSettingsDisplays;
  }
}
