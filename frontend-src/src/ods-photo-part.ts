import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import type { Size } from "./display-shape";
import { messageFrom } from "./error-message";
import { emit } from "./events";
import { imageKind } from "./image-source";
import { dialogStyles, ModalDialog, modalStyles } from "./modal-dialog";
import {
  draggedPart,
  MIDDLE_PART,
  partBox,
  photoView,
  steppedPart,
  storedPart,
  type PhotoPart,
  type PhotoView,
} from "./photo-part";
import { trackPointerGesture } from "./pointer-gesture";
import { strings } from "./strings";
import * as api from "./studio-api";
import { baseStyles, chromeStyles } from "./studio-styles";
import type { DlimgPrimitive, HomeAssistant, SmallPicture } from "./types";

/** How many percent an arrow key moves the part, and with Shift. */
const STEP = 1;
const LARGE_STEP = 10;

const DIRECTIONS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const share = (length: number, whole: number): string =>
  `${(length / whole) * 100}%`;

/**
 * Shows the whole photo of an Image element and lets the user choose which part stays when it is
 * cut to its frame. It reports the part with `photo-part-choose` and changes nothing before.
 */
@customElement("ods-photo-part")
export class OdsPhotoPart extends LitElement {
  static styles = [
    baseStyles,
    chromeStyles,
    modalStyles,
    dialogStyles,
    css`
      /* The buttons stay in view on a phone. */
      .dialog {
        display: flex;
        flex-direction: column;
        width: min(620px, 100%);
        overflow: hidden;
      }
      .dialog > header {
        gap: 10px;
      }
      .content {
        display: grid;
        gap: 12px;
        min-height: 0;
        overflow: auto;
        padding: 6px 20px 16px;
        font-size: 13px;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      p {
        margin: 0;
      }
      .note {
        color: var(--studio-muted);
        font-size: 12px;
      }
      .place {
        display: grid;
        place-items: center;
        min-height: 160px;
        color: var(--studio-muted);
      }
      .photo {
        position: relative;
        justify-self: center;
        /* As high as fits, and no wider than its shape allows then. */
        width: min(100%, min(46vh, 420px) * var(--shape));
        aspect-ratio: var(--shape);
        overflow: hidden;
        /* What the backend draws in the corners beside a photo that is turned a little. */
        background: black;
        user-select: none;
      }
      img {
        position: absolute;
        top: 50%;
        left: 50%;
        max-width: none;
      }
      .part {
        position: absolute;
        border: 2px solid var(--studio-accent);
        outline: none;
        /* What is cut off is darker. */
        box-shadow: 0 0 0 9999px rgba(8, 15, 24, 0.62);
      }
      .part.movable {
        cursor: grab;
        touch-action: none;
      }
      .part.movable:active {
        cursor: grabbing;
      }
      .part:focus-visible {
        border-width: 5px;
      }
      .center {
        margin-inline-end: auto;
      }
      header,
      footer {
        flex: none;
      }
      @media (max-width: 600px) {
        .scrim {
          padding: 10px;
        }
      }
      @media (max-height: 520px) {
        .dialog {
          display: block;
          overflow: auto;
        }
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public image!: DlimgPrimitive;
  /** The size that the element is drawn with. */
  @property({ attribute: false }) public frame!: Size;

  @state() private chosen = MIDDLE_PART;
  @state() private shown?: SmallPicture;
  @state() private failure = "";

  @query(".part") private partElement?: HTMLElement;

  /** Ends a drag under way and puts the part back to where it was. */
  private takeDragBack?: () => void;

  protected readonly modal = new ModalDialog(this, () => this.cancel(), {
    // A drag can end beside the dialog, and the browser calls that a click there.
    staysOnClickBeside: true,
  });

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.takeDragBack?.();
  }

  protected firstUpdated(): void {
    this.chosen = storedPart(this.image);
    void this.load();
  }

  protected updated(changed: PropertyValues): void {
    if (!this.isConnected) return;
    const focused = this.shadowRoot?.activeElement;
    // The button that tried again is gone.
    if (!focused) this.modal.focus();
    const isFree = !focused || focused.matches("dialog");
    if (changed.has("shown") && isFree) this.partElement?.focus();
  }

  private async load(): Promise<void> {
    this.failure = "";
    try {
      this.shown = await api.imagePreview(this.hass, this.image.url);
    } catch (error) {
      const { failed, noAnswer } = strings.photoPart;
      this.failure = failed(messageFrom(error, noAnswer));
    }
  }

  private get view(): PhotoView | undefined {
    return this.shown && photoView(this.shown, this.image, this.frame);
  }

  /** Escape first takes back a drag, as on the canvas. */
  private cancel(): void {
    if (this.takeDragBack) this.takeDragBack();
    else emit(this, "photo-part-close");
  }

  private close(): void {
    emit(this, "photo-part-close");
  }

  private choose(): void {
    if (this.shown) emit(this, "photo-part-choose", { part: this.chosen });
  }

  private center(): void {
    this.chosen = MIDDLE_PART;
  }

  private onPointerDown(event: PointerEvent, view: PhotoView): void {
    const photo = this.partElement?.parentElement;
    if (event.button !== 0 || !photo) return;
    const start = this.chosen;
    const putBack = (): void => {
      this.takeDragBack = undefined;
      this.chosen = start;
    };
    const stop = trackPointerGesture({
      origin: event,
      onMove: (move) => {
        // The photo can get another size meanwhile, when a phone is turned.
        const scale = view.photo.width / photo.getBoundingClientRect().width;
        this.chosen = draggedPart(
          view,
          start,
          (move.clientX - event.clientX) * scale,
          (move.clientY - event.clientY) * scale
        );
      },
      onEnd: () => {
        this.takeDragBack = undefined;
      },
      onCancel: putBack,
    });
    this.takeDragBack = () => {
      stop();
      putBack();
    };
  }

  private onKeyDown(event: KeyboardEvent, view: PhotoView): void {
    const direction = DIRECTIONS[event.key];
    if (!direction || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (this.takeDragBack) return;
    const step = event.shiftKey ? LARGE_STEP : STEP;
    const [dx, dy] = direction;
    this.chosen = steppedPart(view, this.chosen, dx * step, dy * step);
  }

  /** Where the part is, in words; only for the sides on which there is a choice. */
  private placeText({ room }: PhotoView, { across, down }: PhotoPart): string {
    const text = strings.photoPart;
    const [first, second] = [across, down].map((percent) =>
      percent.toLocaleString(this.hass.language)
    );
    if (room.x === 0) return text.down(second);
    return room.y === 0 ? text.across(first) : text.place(first, second);
  }

  private renderPart(view: PhotoView): TemplateResult {
    const { photo, room } = view;
    const box = partBox(view, this.chosen);
    const style = styleMap({
      left: share(box.x, photo.width),
      top: share(box.y, photo.height),
      width: share(box.width, photo.width),
      height: share(box.height, photo.height),
    });
    if (room.x === 0 && room.y === 0) {
      return html`
        <div class="part" style=${style}></div>
      `;
    }
    return html`
      <div
        class="part movable"
        style=${style}
        role="slider"
        tabindex="0"
        aria-label=${strings.photoPart.frame}
        aria-orientation=${room.x > 0 ? "horizontal" : "vertical"}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow=${room.x > 0 ? this.chosen.across : this.chosen.down}
        aria-valuetext=${this.placeText(view, this.chosen)}
        @pointerdown=${(event: PointerEvent) => this.onPointerDown(event, view)}
        @keydown=${(event: KeyboardEvent) => this.onKeyDown(event, view)}
      ></div>
    `;
  }

  /** The photo turned as the element says. The backend has already put it upright. */
  private renderPhoto(
    { picture, width, height }: SmallPicture,
    view: PhotoView
  ): TemplateResult {
    const { photo } = view;
    const style = styleMap({
      width: share(width, photo.width),
      height: share(height, photo.height),
      transform: `translate(-50%, -50%) rotate(${this.image.rotate}deg)`,
    });
    return html`
      <div class="photo" style=${`--shape: ${photo.width / photo.height}`}>
        <img src=${picture} alt="" draggable="false" style=${style} />
        ${this.renderPart(view)}
      </div>
    `;
  }

  private renderFailure(): TemplateResult {
    return html`
      <ha-alert alert-type="error" role="alert">${this.failure}</ha-alert>
      <div>
        <ha-button appearance="filled" @click=${this.load}>
          ${strings.photoPart.tryAgain}
        </ha-button>
      </div>
    `;
  }

  private renderContent(): TemplateResult {
    const { shown, view, image } = this;
    const { loading, fits, help, changing } = strings.photoPart;
    if (this.failure) return this.renderFailure();
    if (!shown || !view) {
      return html`
        <p class="place" role="status">${loading}</p>
      `;
    }
    const hasChoice = view.room.x > 0 || view.room.y > 0;
    return html`
      <p>${hasChoice ? help : fits}</p>
      ${this.renderPhoto(shown, view)}
      ${
        hasChoice && imageKind(image.url) === "entity"
          ? html`
              <p class="note">${changing(image.url)}</p>
            `
          : nothing
      }
    `;
  }

  protected render(): TemplateResult {
    const text = strings.photoPart;
    return html`
      <dialog class="scrim" tabindex="-1" aria-labelledby="photo-part-title">
        <section class="dialog">
          <header>
            <h2 id="photo-part-title">${text.choose}</h2>
            <button
              class="icon-button"
              title=${strings.common.close}
              aria-label=${strings.common.close}
              @click=${this.close}
            >
              <ha-icon icon="mdi:close"></ha-icon>
            </button>
          </header>
          <div class="content">${this.renderContent()}</div>
          <footer>
            <ha-button
              class="center"
              appearance="plain"
              .disabled=${!this.shown}
              @click=${this.center}
            >
              ${text.center}
            </ha-button>
            <ha-button appearance="plain" @click=${this.close}>
              ${strings.common.cancel}
            </ha-button>
            <ha-button
              variant="brand"
              appearance="filled"
              .disabled=${!this.shown}
              @click=${this.choose}
            >
              ${text.use}
            </ha-button>
          </footer>
        </section>
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-photo-part": OdsPhotoPart;
  }
}
