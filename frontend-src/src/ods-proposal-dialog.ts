import {
  css,
  html,
  LitElement,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property } from "lit/decorators.js";
import { dashboardTime } from "./dashboards";
import { emit } from "./events";
import * as modal from "./modal-dialog";
import {
  changeTexts,
  failedNote,
  proposalTitle,
  type Definitions,
} from "./proposal-changes";
import { strings } from "./strings";
import { baseStyles, chromeStyles } from "./studio-styles";
import type { HomeAssistant, ProposalReview, WaitingProposal } from "./types";
import { visibleLines } from "./visible-text";
import "./ods-note";
import "./ods-proposal-pictures";

type Decision = "proposal-apply" | "proposal-draft" | "proposal-discard";

/**
 * What an AI assistant proposes, for the user to decide: the pictures, and a sentence for
 * each change. It only reports the decision, about the `review` it shows.
 */
@customElement("ods-proposal-dialog")
export class OdsProposalDialog extends LitElement {
  static styles = [
    baseStyles,
    chromeStyles,
    modal.modalStyles,
    modal.dialogStyles,
    modal.pictureDialogStyles,
    css`
      h2 {
        overflow-wrap: anywhere;
      }
      /* A long name must leave room for the rest. */
      header > div {
        max-height: 30vh;
        overflow: auto;
      }
      .icon-button {
        flex: none;
      }
      blockquote {
        margin: 0;
        padding: 8px 12px;
        border-inline-start: 3px solid var(--studio-accent);
        background: var(--studio-accent-soft);
      }
      .dialog footer[hidden] {
        display: none;
      }
      .words {
        white-space: pre-line;
      }
      ul {
        margin: 0;
        padding-inline-start: 20px;
      }
      li,
      .words {
        unicode-bidi: plaintext;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public proposal!: WaitingProposal;
  /** Missing while it is loaded. */
  @property({ attribute: false }) public review?: ProposalReview;
  @property({ attribute: false }) public definitions!: Definitions;
  @property() public language = "en";
  /** Why the review is another one than a moment ago. */
  @property() public notice = "";
  /** Why there is no review, or why the decision did not work. */
  @property() public error = "";
  @property({ type: Boolean }) public busy = false;
  /** Whether the proposal does not wait any more. */
  @property({ type: Boolean }) public gone = false;
  /** Whether the dashboard is open in the editor. Only there it can be applied. */
  @property({ type: Boolean }) public inEditor = false;

  protected readonly modal = new modal.ModalDialog(this, () => this.close());

  /** The news stand at the top, and the button that was used can be disabled or gone. */
  protected updated(changed: PropertyValues<this>): void {
    const isNews =
      (changed.has("notice") && this.notice) ||
      (changed.has("error") && this.error);
    if (!isNews) return;
    this.renderRoot.querySelector("[role=status]")?.scrollIntoView();
    this.focus();
  }

  public focus(): void {
    this.modal.focus();
  }

  private close(): void {
    emit(this, "proposal-close");
  }

  private renderReview(review: ProposalReview): TemplateResult {
    const text = strings.proposals;
    const failed = failedNote(review);
    const texts = changeTexts(review, this.definitions);
    const changes = texts.length > 0 || failed ? texts : [text.nothingNew];
    return html`
      <blockquote ?hidden=${!review.note}>
        <p class="note">${text.note}</p>
        <p class="words">${visibleLines(review.note)}</p>
      </blockquote>
      <ods-proposal-pictures
        .hass=${this.hass}
        .review=${review}
      ></ods-proposal-pictures>
      ${
        failed &&
        html`
          <ods-note .note=${failed}></ods-note>
        `
      }
      <ul
        aria-label=${text.listLabel}
        ?hidden=${!review.before || changes.length === 0}
      >
        ${changes.map(
          (change) => html`
            <li>${change}</li>
          `
        )}
      </ul>
      <p class="note">
        ${this.canApply ? text.notSaved : ""} ${text.draftIsSaved}
      </p>
    `;
  }

  private renderBody(): TemplateResult {
    const { review, error, notice } = this;
    const { doesNotFit, loading } = strings.proposals;
    const isUnfit = review && !review.canApply;
    const alerts = [
      { type: "info", text: notice },
      { type: "error", text: error },
      { type: "warning", text: isUnfit ? doesNotFit : "" },
    ].filter(({ text }) => text);
    return html`
      <div class="body" tabindex="0">
        <div role="status">
          ${alerts.map(
            ({ type, text }) => html`
              <ha-alert alert-type=${type}>${text}</ha-alert>
            `
          )}
        </div>
        ${
          review
            ? this.renderReview(review)
            : html`
                <p>${error ? "" : loading}</p>
              `
        }
      </div>
    `;
  }

  private get canApply(): boolean {
    const { review, inEditor } = this;
    return Boolean(
      inEditor && review?.canApply && review.before && review.changes.length > 0
    );
  }

  /** What the user can decide, the usual choice last. */
  private get decisions(): Array<[Decision, string]> {
    const { discard, separate, draft } = strings.proposals;
    const label = this.review?.before ? separate : draft;
    return [
      ["proposal-discard", discard],
      ...(this.review ? [["proposal-draft", label] as [Decision, string]] : []),
      ...(this.canApply
        ? [["proposal-apply", strings.common.apply] as [Decision, string]]
        : []),
    ];
  }

  private renderDecision(
    [decision, label]: [Decision, string],
    isUsual: boolean
  ): TemplateResult {
    return html`
      <ha-button
        appearance=${isUsual ? "filled" : "plain"}
        .disabled=${this.busy || !this.review}
        @click=${() => emit(this, decision)}
      >
        ${label}
      </ha-button>
    `;
  }

  protected render(): TemplateResult {
    const { decisions } = this;
    return html`
      <dialog class="scrim" tabindex="-1" aria-labelledby="proposal-title">
        <section class="dialog">
          <header>
            <div>
              <span class="eyebrow">${strings.proposals.title}</span>
              <h2 id="proposal-title">${proposalTitle(this.proposal)}</h2>
              <span class="note">
                ${dashboardTime({ updatedAt: this.proposal.createdAt }, this.language)}
              </span>
            </div>
            <button
              class="icon-button"
              aria-label=${strings.common.close}
              @click=${this.close}
            >
              <ha-icon icon="mdi:close"></ha-icon>
            </button>
          </header>
          ${this.renderBody()}
          <footer ?hidden=${this.gone}>
            ${decisions.map((decision, index) =>
              this.renderDecision(
                decision,
                index > 0 && index === decisions.length - 1
              )
            )}
          </footer>
        </section>
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-proposal-dialog": OdsProposalDialog;
  }
}
