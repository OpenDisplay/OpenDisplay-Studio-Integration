import {
  css,
  html,
  LitElement,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { KeptPictures } from "./kept-pictures";
import { goneText, loadProblem } from "./sent-picture";
import { strings } from "./strings";
import { baseStyles } from "./studio-styles";
import type { HomeAssistant, LastPicture } from "./types";
import { renderUpright, type LoadedPicture } from "./upright-picture";

/** The last picture that got to a display. Its place stays as large without the picture. */
@customElement("ods-kept-picture")
export class OdsKeptPicture extends LitElement {
  static styles = [
    baseStyles,
    css`
      :host {
        --height: 180px;
        display: grid;
        place-items: center start;
        height: var(--height);
      }
      :host([small]) {
        --height: 54px;
        place-items: center;
        width: 72px;
      }
      /* As high as fits, and no wider than its shape allows then. */
      svg {
        width: min(100%, var(--height) * var(--shape));
        height: auto;
        border: 1px solid var(--studio-border);
        border-radius: 3px;
      }
      p {
        display: grid;
        place-content: center;
        justify-items: center;
        gap: 6px;
        width: 100%;
        height: 100%;
        margin: 0;
        border: 1px dashed var(--studio-border);
        border-radius: 6px;
        color: var(--studio-muted);
        text-align: center;
      }
      ha-icon {
        --mdc-icon-size: 20px;
        width: 20px;
        height: 20px;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public deviceId!: string;
  @property({ attribute: false }) public pictures!: KeptPictures;
  /** None if nothing arrived yet. */
  @property({ attribute: false }) public picture?: LastPicture;
  /** For a list, where the words beside it say what it is. */
  @property({ type: Boolean, reflect: true }) public small = false;

  @state() private shown?: LoadedPicture;
  /** Why there is none. */
  @state() private problem = "";
  private asked?: Promise<LoadedPicture>;

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("picture")) void this.follow();
  }

  private async follow(): Promise<void> {
    const { hass, deviceId, picture, small } = this;
    const asked = this.pictures.get(hass, deviceId, picture, small);
    if (asked && asked === this.asked) return;
    this.asked = asked;
    this.shown = undefined;
    this.problem = "";
    if (!asked) {
      const { noPicture } = strings.displays.health;
      this.problem = goneText(picture?.picture ?? null) || noPicture;
      return;
    }
    try {
      const shown = await asked;
      if (this.asked === asked) this.shown = shown;
    } catch (error) {
      if (this.asked === asked) this.problem = loadProblem(error).text;
    }
  }

  protected render(): TemplateResult {
    const { shown, small, problem } = this;
    if (shown) {
      return renderUpright(shown, strings.displays.sentPicture.picture);
    }
    return html`
      <p>
        <ha-icon
          icon=${problem ? "mdi:image-off-outline" : "mdi:image-outline"}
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
