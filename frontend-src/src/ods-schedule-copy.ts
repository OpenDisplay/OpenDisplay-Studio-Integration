import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import {
  batteryWarning,
  durationText,
  hasUsual,
  withShortest,
} from "./display-schedules";
import { serverClockOf } from "./moment-text";
import { renderAlert, renderAnswer, renderHelp } from "./page-parts";
import {
  changedRows,
  copyFailure,
  intervalToAllow,
  noteTexts,
  problemTexts,
  reviewFailure,
  whyNotTo,
  type CopyReview,
  type CopyRow,
} from "./schedule-copy";
import { strings } from "./strings";
import * as api from "./studio-api";
import {
  baseStyles,
  factStyles,
  settingsStyles,
  stateStyles,
} from "./studio-styles";
import type { Dashboard, HomeAssistant, ScheduledDisplay } from "./types";
import "./ods-confirm-dialog";

/** How far the user is with the display that was chosen. */
interface Step {
  target: ScheduledDisplay;
  /** Another shortest interval for it, which the user allowed. */
  minutes?: number;
  review?: CopyReview;
  /** What became of the last try to copy. */
  news?: string;
  /** Why there is no review. */
  failure?: string;
  isCopying?: boolean;
  isDone?: boolean;
}

/** Copies the schedule of a display to another one, after a look at what will change. */
@customElement("ods-schedule-copy")
export class OdsScheduleCopy extends LitElement {
  static styles = [
    baseStyles,
    factStyles,
    settingsStyles,
    stateStyles,
    css`
      :host {
        display: contents;
      }
      .change {
        justify-self: start;
      }
      ods-confirm-dialog {
        --confirm-width: 620px;
      }
      .content {
        display: grid;
        gap: 14px;
        padding: 0 20px 18px;
        font-size: 13px;
        overflow-wrap: anywhere;
      }
      .content :is(p, h3) {
        margin: 0;
        font-size: inherit;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;
  @property({ attribute: false }) public others: ScheduledDisplay[] = [];
  @property({ attribute: false }) public dashboards: Dashboard[] = [];

  /** There is none while the dialog is closed. */
  @state() private step?: Step | "choice";
  @query("ods-confirm-dialog")
  private dialog?: HTMLElementTagNameMap["ods-confirm-dialog"];

  /** The button that was pressed can go away together with its step. */
  protected async updated(): Promise<void> {
    const { dialog } = this;
    await dialog?.updateComplete;
    if (dialog?.isConnected && !dialog.matches(":focus-within")) dialog.focus();
  }

  private close(): void {
    this.step = undefined;
  }

  private requestFor({ target, minutes }: Step): api.CopyRequest {
    return {
      from_device_id: this.display.deviceId,
      to_device_id: target.deviceId,
      minimum_minutes: minutes,
    };
  }

  /** The dialog can be closed, or opened again, before the answer comes. */
  private async load(step: Step): Promise<void> {
    this.step = step;
    const answer = await api
      .reviewScheduleCopy(this.hass, this.requestFor(step))
      .then(
        (review) => ({ review }),
        (error: unknown) => ({ failure: reviewFailure(error, this.display) })
      );
    if (this.step === step) this.step = { ...step, ...answer };
  }

  private async copy(step: Step, { token }: CopyReview): Promise<void> {
    const { target, minutes } = step;
    this.step = { ...step, isCopying: true };
    try {
      await api.copySchedule(this.hass, { ...this.requestFor(step), token });
      const news = strings.displays.copy.done(this.display.name, target.name);
      this.step = { target, news, isDone: true };
    } catch (error) {
      await this.load({ target, minutes, news: copyFailure(error) });
    }
  }

  /** One that cannot be chosen is no button, but says why. */
  private renderTarget(
    target: ScheduledDisplay
  ): TemplateResult | typeof nothing {
    const { name, width, height } = target;
    const size =
      width && height ? strings.common.sizeInPixels(width, height) : "";
    const known = [name, size].filter(Boolean).join(" · ");
    const why = whyNotTo(this.display, target);
    if (why) return renderHelp(`${known} · ${why}`);
    return renderAnswer(known, () => this.load({ target }));
  }

  private renderRow({ label, before, after }: CopyRow): TemplateResult {
    const text = strings.displays.copy;
    const isAlike = before.join() === after.join();
    const renderSide = (title: string, lines: string[]) => html`
      <div>
        <dt>${title}</dt>
        ${lines.map(
          (line) => html`
            <dd>${line}</dd>
          `
        )}
      </div>
    `;
    return html`
      <section>
        <h3>${label}</h3>
        <dl>
          ${renderSide(text.now, before)} ${renderSide(text.after, after)}
        </dl>
        ${renderHelp(isAlike ? text.readsTheSame : "")}
      </section>
    `;
  }

  /** Turns that are too short have a way out, which can cost battery. */
  private renderReview(
    { target, minutes }: Step,
    review: CopyReview
  ): TemplateResult {
    const { language } = this.hass;
    const { allowUpdates } = strings.displays.list;
    const wanted = intervalToAllow(review, target);
    const shortest = wanted ?? minutes;
    const warning = shortest
      ? batteryWarning(withShortest(target, shortest), language)
      : "";
    const notes = noteTexts(review, this.display, target);
    return html`
      ${
        wanted
          ? renderAnswer(allowUpdates(durationText(wanted, language)), () =>
              this.load({ target, minutes: wanted })
            )
          : nothing
      }
      ${[warning, ...notes].map((text) => renderAlert("warning", text))}
    `;
  }

  private renderStep(step: Step): TemplateResult {
    const { target, review, news = "", failure = "", isDone, isCopying } = step;
    const { hass, display, dashboards } = this;
    const text = strings.displays.copy;
    const { close, cancel } = strings.common;
    const clock = serverClockOf(hass);
    const rows = review ? changedRows(review, target, dashboards, clock) : [];
    const problems = review ? problemTexts(review, hass.language) : [];
    const isRefused = problems.length > 0;
    const isSame = review && !isRefused && rows.length === 0;
    const isLoading = !review && !failure && !isDone;
    const status = isSame ? text.same(display.name, target.name) : news;
    const canCopy = review && !isRefused && !isSame;
    return html`
      <ods-confirm-dialog
        heading=${text.to(target.name)}
        body=${isRefused ? text.refused(target.name) : ""}
        .names=${problems}
        .busy=${isCopying ?? false}
        .error=${failure}
        confirmLabel=${canCopy ? text.confirm(target.name) : ""}
        cancelLabel=${isDone || isSame ? close : cancel}
        @confirm-accept=${() => review && this.copy(step, review)}
        @confirm-cancel=${this.close}
      >
        <div class="content">
          <p role="status">${isLoading ? text.loading : status}</p>
          ${review ? this.renderReview(step, review) : nothing}
          ${rows.map((row) => this.renderRow(row))}
        </div>
      </ods-confirm-dialog>
    `;
  }

  private renderChoice(): TemplateResult {
    const { open, choose } = strings.displays.copy;
    return html`
      <ods-confirm-dialog
        heading=${open}
        body=${choose(this.display.name)}
        @confirm-cancel=${this.close}
      >
        <div class="content">
          ${this.others.map((other) => this.renderTarget(other))}
        </div>
      </ods-confirm-dialog>
    `;
  }

  protected render(): TemplateResult | typeof nothing {
    const { step } = this;
    const canCopy = hasUsual(this.display) && this.others.length > 0;
    if (!canCopy && !step) return nothing;
    const review = typeof step === "object" ? this.renderStep(step) : nothing;
    return html`
      <button
        type="button"
        class="change"
        aria-haspopup="dialog"
        @click=${() => (this.step = "choice")}
      >
        <ha-icon icon="mdi:content-copy"></ha-icon>
        ${strings.displays.copy.open}
      </button>
      ${step === "choice" ? this.renderChoice() : review}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-schedule-copy": OdsScheduleCopy;
  }
}
