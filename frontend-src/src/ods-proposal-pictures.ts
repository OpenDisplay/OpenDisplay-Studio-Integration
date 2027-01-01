import {
  css,
  html,
  LitElement,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { strings } from "./strings";
import * as api from "./studio-api";
import { baseStyles } from "./studio-styles";
import type { HomeAssistant, ProposalReview } from "./types";

/** The dashboard as it is and as an AI assistant proposes it. A new one has only the second. */
@customElement("ods-proposal-pictures")
export class OdsProposalPictures extends LitElement {
  static styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
        gap: 8px 14px;
      }
      figure,
      p {
        margin: 0;
      }
      p {
        color: var(--studio-muted);
      }
      .hint {
        grid-column: 1 / -1;
        font-size: 12px;
      }
      img {
        display: block;
        max-width: 100%;
        max-height: 40vh;
        border: 1px solid var(--studio-border);
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public review!: ProposalReview;

  /** The addresses: empty if there is no picture, and missing until it is drawn. */
  @state() private current?: string;
  @state() private proposed?: string;

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("review")) void this.draw(this.review);
  }

  private async draw(review: ProposalReview): Promise<void> {
    this.current = undefined;
    this.proposed = undefined;
    const [current, proposed] = await Promise.all([
      review.before ? this.pictureOf(review.before) : "",
      // Nobody has allowed its web addresses yet.
      this.pictureOf(review.dashboard, true),
    ]);
    if (review !== this.review) return;
    this.current = current;
    this.proposed = proposed;
  }

  private async pictureOf(
    dashboard: ProposalReview["dashboard"],
    withoutWeb = false
  ): Promise<string> {
    try {
      const drawn = await api.previewSending(this.hass, dashboard, {
        withoutWeb,
      });
      return drawn.imageUrl;
    } catch {
      return "";
    }
  }

  private renderPicture(caption: string, url?: string): TemplateResult {
    const { drawing, noPicture } = strings.versions;
    const place = html`
      <p>${url === undefined ? drawing : noPicture}</p>
    `;
    const image = html`
      <img src=${url ?? ""} alt=${caption} />
    `;
    return html`
      <figure>
        <figcaption>${caption}</figcaption>
        ${url ? image : place}
      </figure>
    `;
  }

  protected render(): TemplateResult {
    const { current, asRead, proposed, withoutWeb } = strings.proposals;
    const { before, canApply } = this.review;
    // What does not fit any more is shown with the dashboard that the assistant knew.
    const caption = canApply ? current : asRead;
    return html`
      ${before && this.renderPicture(caption, this.current)}
      ${this.renderPicture(proposed, this.proposed)}
      <p class="hint">${withoutWeb}</p>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-proposal-pictures": OdsProposalPictures;
  }
}
