import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { inputValue } from "./dom";
import { emit } from "./events";
import {
  END_KINDS,
  endFailure,
  RULE_MINUTES,
  type EndKind,
  type RuleEnd,
} from "./rule-end";
import { strings } from "./strings";
import { baseStyles, fieldStyles, settingsStyles } from "./studio-styles";

/** How long a rule lasts: for good, for some minutes or until a time. It checks that too. */
@customElement("ods-rule-end")
export class OdsRuleEnd extends LitElement {
  static styles = [
    baseStyles,
    fieldStyles,
    settingsStyles,
    css`
      :host {
        display: grid;
        gap: 6px;
        min-width: 0;
      }
      .field-label,
      p {
        margin: 0;
      }
      .box {
        height: 34px;
      }
      ha-alert {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) public end!: RuleEnd;
  /** What the user should know about this end. */
  @property({ attribute: false }) public help: string[] = [];
  @property({ type: Boolean }) public disabled = false;

  private change(change: Partial<RuleEnd>): void {
    emit(this, "rule-end-change", { end: { ...this.end, ...change } });
  }

  private onKind(event: Event): void {
    this.change({ kind: inputValue(event) as EndKind });
  }

  private onMinutes(event: Event): void {
    this.change({ minutes: inputValue(event) });
  }

  private onTime(event: Event): void {
    this.change({ time: inputValue(event) });
  }

  private renderKinds(): TemplateResult {
    const { ends } = strings.displays.rules.page;
    return html`
      <div class="box ${this.disabled ? "disabled" : ""}">
        <select id="kind" .disabled=${this.disabled} @change=${this.onKind}>
          ${END_KINDS.map(
            (kind) => html`
              <option value=${kind} .selected=${live(kind === this.end.kind)}>
                ${ends[kind]}
              </option>
            `
          )}
        </select>
      </div>
    `;
  }

  private renderMinutes(failure: string): TemplateResult {
    const [first, last] = RULE_MINUTES;
    return html`
      <label class="box ${this.disabled ? "disabled" : ""}">
        <span class="inner-label">${strings.displays.rules.page.minutes}</span>
        <input
          type="number"
          min=${first}
          max=${last}
          aria-invalid=${failure ? "true" : "false"}
          aria-describedby=${failure ? "failure" : nothing}
          .value=${live(this.end.minutes)}
          .readOnly=${this.disabled}
          @input=${this.onMinutes}
        />
      </label>
    `;
  }

  private renderTime(failure: string): TemplateResult {
    return html`
      <label class="box ${this.disabled ? "disabled" : ""}">
        <span class="inner-label">${strings.displays.rules.page.time}</span>
        <input
          type="time"
          aria-invalid=${failure ? "true" : "false"}
          aria-describedby=${failure ? "failure" : nothing}
          .value=${live(this.end.time)}
          .readOnly=${this.disabled}
          @input=${this.onTime}
        />
      </label>
    `;
  }

  private renderValue(): TemplateResult | typeof nothing {
    const { kind } = this.end;
    if (kind === "stays") return nothing;
    const failure = endFailure(this.end);
    return html`
      ${kind === "for" ? this.renderMinutes(failure) : this.renderTime(failure)}
      ${
        failure
          ? html`
              <ha-alert id="failure" alert-type="error">${failure}</ha-alert>
            `
          : nothing
      }
    `;
  }

  protected render(): TemplateResult {
    return html`
      <label class="field-label" for="kind">
        ${strings.displays.rules.page.howLong}
      </label>
      ${this.renderKinds()} ${this.renderValue()}
      ${this.help.map(
        (text) => html`
          <p class="field-help">${text}</p>
        `
      )}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-rule-end": OdsRuleEnd;
  }
}
