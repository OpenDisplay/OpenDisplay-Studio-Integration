import {
  css,
  html,
  LitElement,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { goneText, loadProblem } from "./sent-picture";
import { strings } from "./strings";
import { baseStyles } from "./studio-styles";
import type { HomeAssistant, LastPicture } from "./types";
import {
  loadSentPicture,
  renderUpright,
  type LoadedPicture,
} from "./upright-picture";

/** The last picture that got to a display. Its place stays as large without the picture. */
@customElement("ods-kept-picture")
export class OdsKeptPicture extends LitElement {
  static styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        place-items: center start;
        width: 100%;
        height: 180px;
      }
      :host([small]) {
        place-items: center;
        width: 72px;
        height: 54px;
      }
      svg {
        width: auto;
        max-width: 100%;
        height: auto;
        max-height: 100%;
        border: 1px solid var(--studio-border);
        border-radius: 6px;
      }
      /* As high as fits, and no wider than its shape allows then. */
      :host(:not([small])) svg {
        max-width: min(100%, 180px * var(--shape));
      }
      :host([small]) svg {
        width: min(72px, 54px * var(--shape));
        border-radius: 3px;
      }
      .none {
        display: grid;
        place-content: center;
        justify-items: center;
        gap: 6px;
        width: 100%;
        height: 100%;
        margin: 0;
        padding: 0 12px;
        border: 1px dashed var(--studio-border);
        border-radius: 6px;
        color: var(--studio-muted);
        text-align: center;
      }
      :host([small]) .none {
        padding: 0;
      }
      .none ha-icon {
        --mdc-icon-size: 20px;
        width: 20px;
        height: 20px;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public deviceId!: string;
  /** None if nothing arrived yet. Then, and in a list, no words stand in its place. */
  @property({ attribute: false }) public picture?: LastPicture;
  /** For a list, where the words beside it say what it is. */
  @property({ type: Boolean, reflect: true }) public small = false;

  @state() private shown?: LoadedPicture;
  /** Why there is none. */
  @state() private problem = "";
  /** The send whose picture is shown or on its way. */
  private askedFor = "";

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("picture")) void this.follow();
  }

  /** Asks only for another picture, or once more with the next news after it failed. */
  private async follow(): Promise<void> {
    const { hass, deviceId, picture, small } = this;
    const isKept = picture?.picture === "kept";
    const sendId = isKept ? picture.sendId : "";
    if (sendId && sendId === this.askedFor) return;
    this.askedFor = sendId;
    this.shown = undefined;
    this.problem = picture ? goneText(picture.picture) : "";
    if (!sendId) return;
    try {
      const shown = await loadSentPicture(hass, deviceId, sendId, small);
      if (this.askedFor === sendId) this.shown = shown;
    } catch (error) {
      if (this.askedFor !== sendId) return;
      this.askedFor = "";
      this.problem = loadProblem(error).text;
    }
  }

  protected render(): TemplateResult {
    const { shown, small, problem } = this;
    if (shown) {
      return renderUpright(shown, strings.displays.sentPicture.picture);
    }
    const isLoading = this.askedFor !== "";
    return html`
      <p class="none">
        <ha-icon
          icon=${isLoading ? "mdi:image-outline" : "mdi:image-off-outline"}
        ></ha-icon>
        ${small ? "" : problem}
      </p>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-kept-picture": OdsKeptPicture;
  }
}
