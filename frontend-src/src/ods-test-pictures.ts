import {
  css,
  html,
  LitElement,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { fullColorText } from "./color-settings";
import { hasSameMargins } from "./display-margins";
import type { Size } from "./display-shape";
import type { OdsEvent } from "./events";
import { renderAlert, renderHelp } from "./page-parts";
import { loadProblem, resendProblem } from "./sent-picture";
import { strings } from "./strings";
import * as api from "./studio-api";
import { baseStyles, settingsStyles } from "./studio-styles";
import type {
  HomeAssistant,
  PrimitiveField,
  ScheduledDisplay,
  TestPicture,
  TestPictureKind,
  WantedTestPicture,
} from "./types";
import { renderUpright, withSize } from "./upright-picture";
import "./ods-value-field";

type ShownPicture = TestPicture & Size & { kind: TestPictureKind };

const NO_MARGINS = { top: 0, right: 0, bottom: 0, left: 0 };

const kindField = (): PrimitiveField => ({
  key: "picture",
  label: strings.displays.testPictures.title,
  shape: "enum",
  section: "layout",
  required: true,
  options: Object.keys(strings.displays.testPictures.kinds),
  optionLabels: strings.displays.testPictures.kinds,
});

/** What of a display changes its picture, to compare. */
const drawnFor = (display: ScheduledDisplay): string => {
  const { isLoaded, width, height, margins, marginsError } = display;
  return JSON.stringify([isLoaded, width, height, margins, marginsError]);
};

const besideFrameField = (): PrimitiveField => ({
  key: "besideFrame",
  label: strings.displays.testPictures.besideFrame,
  shape: "boolean",
  section: "layout",
});

/**
 * Pictures that show what a display can do: its colors, its shades, how small a text can be and
 * how much the frame hides. Each is shown first, and only the button sends it.
 */
@customElement("ods-test-pictures")
export class OdsTestPictures extends LitElement {
  static styles = [
    baseStyles,
    settingsStyles,
    css`
      :host {
        display: block;
      }
      .content {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        justify-items: start;
        gap: 8px;
        margin-top: 10px;
      }
      p {
        margin: 0;
      }
      ods-value-field,
      ha-alert {
        width: 100%;
      }
      /* As high as fits, and no wider than its shape allows then. */
      svg {
        max-width: min(100%, min(46vh, 420px) * var(--shape));
        height: auto;
        border: 1px solid var(--studio-border);
        border-radius: 6px;
      }
      /* It is still the one before. */
      [aria-busy="true"] > svg {
        opacity: 0.4;
      }
    `,
  ];

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public display!: ScheduledDisplay;

  @state() private isOpen = false;
  @state() private kind: TestPictureKind = "colors";
  @state() private wantsBesideFrame = false;
  @state() private shown?: ShownPicture;
  @state() private isDrawing = false;
  @state() private isSending = false;
  @state() private hasSent = false;
  @state() private problem = "";
  /** A drawn picture counts only as long as nothing else was chosen. */
  private round = 0;

  protected willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get("display");
    if (!before) return;
    if (drawnFor(before) !== drawnFor(this.display)) void this.draw();
  }

  /** Without usable margins the frame hides nothing that Studio knows of. */
  private get canBeBesideFrame(): boolean {
    const { margins, marginsError } = this.display;
    const hasMargins = !marginsError && !hasSameMargins(margins, NO_MARGINS);
    return this.kind === "edges" && hasMargins;
  }

  private get wanted(): WantedTestPicture {
    return {
      device_id: this.display.deviceId,
      picture: this.kind,
      beside_frame: this.canBeBesideFrame && this.wantsBesideFrame,
    };
  }

  private async draw(): Promise<void> {
    this.round += 1;
    const { round, kind } = this;
    if (!this.isOpen || !this.display.isLoaded) return;
    this.isDrawing = true;
    this.hasSent = false;
    this.problem = "";
    try {
      const answer = await api.testPicture(this.hass, this.wanted);
      const shown = await withSize(answer);
      if (round !== this.round) return;
      this.shown = { ...shown, kind };
    } catch (error) {
      if (round !== this.round) return;
      this.shown = undefined;
      this.problem = loadProblem(error).text;
    }
    this.isDrawing = false;
  }

  private onSend(event: MouseEvent): void {
    // The second press of a double click must not send it again.
    if (!this.isSending && event.detail <= 1) void this.send();
  }

  private async send(): Promise<void> {
    this.isSending = true;
    this.hasSent = false;
    this.problem = "";
    try {
      const answer = await api.sendTestPicture(this.hass, this.wanted);
      this.hasSent = !answer?.isReplaced;
      if (answer?.isReplaced) this.problem = strings.delivery.card.replaced;
    } catch (error) {
      this.problem = resendProblem(error).text;
    }
    this.isSending = false;
  }

  private onToggle(event: Event): void {
    this.isOpen = (event.currentTarget as HTMLDetailsElement).open;
    void this.draw();
  }

  private onKind(event: OdsEvent<"primitive-field-change">): void {
    event.stopPropagation();
    this.kind = event.detail.value as TestPictureKind;
    void this.draw();
  }

  private onBesideFrame(event: OdsEvent<"primitive-field-change">): void {
    event.stopPropagation();
    this.wantsBesideFrame = Boolean(event.detail.value);
    void this.draw();
  }

  private renderBesideFrame(): TemplateResult | typeof nothing {
    if (!this.canBeBesideFrame) return nothing;
    return html`
      <ods-value-field
        .field=${besideFrameField()}
        .value=${this.wantsBesideFrame}
        .disabled=${this.isSending}
        @primitive-field-change=${this.onBesideFrame}
      ></ods-value-field>
    `;
  }

  private renderPicture(shown: ShownPicture): TemplateResult {
    const { kinds, picture } = strings.displays.testPictures;
    const { name, width, height } = this.display;
    const size = strings.common.sizeInPixels(width ?? 0, height ?? 0);
    const reason = shown.fullColor;
    const colors = fullColorText({
      hasColorLibrary: reason !== "no_library",
      displayReason: reason === "no_library" ? null : reason,
      isResized: false,
    });
    return html`
      ${renderUpright(shown, picture(kinds[shown.kind]))}
      ${renderHelp(`${name} · ${size}`)} ${renderHelp(colors ?? "")}
    `;
  }

  private renderSend(): TemplateResult {
    const { replaces, send } = strings.displays.testPictures;
    const { isSending } = this;
    return html`
      ${renderHelp(replaces)}
      <ha-button
        appearance="filled"
        aria-busy=${isSending ? "true" : "false"}
        .disabled=${this.isDrawing}
        @click=${this.onSend}
      >
        ${isSending ? strings.header.sendingToDevice : send(this.display.name)}
      </ha-button>
    `;
  }

  private renderContent(): TemplateResult {
    const { sentPicture, testPictures } = strings.displays;
    if (!this.display.isLoaded) {
      return html`
        ${renderHelp(sentPicture.unreachable)}
      `;
    }
    const { shown, isDrawing, wanted } = this;
    const help = wanted.beside_frame
      ? testPictures.besideFrameHelp
      : testPictures.help[this.kind];
    return html`
      ${renderHelp(testPictures.intro)}
      <ods-value-field
        compact
        .field=${kindField()}
        .value=${this.kind}
        .disabled=${this.isSending}
        @primitive-field-change=${this.onKind}
      ></ods-value-field>
      ${renderHelp(help)} ${this.renderBesideFrame()}
      ${isDrawing && !shown ? renderHelp(sentPicture.loading) : nothing}
      ${shown ? this.renderPicture(shown) : nothing}
      ${shown ? this.renderSend() : nothing}
      <div role="status">
        ${renderAlert("warning", this.problem)}
        ${renderHelp(this.hasSent ? testPictures.sent : "")}
      </div>
    `;
  }

  protected render(): TemplateResult {
    return html`
      <details class="disclosure" @toggle=${this.onToggle}>
        <summary>${strings.displays.testPictures.title}</summary>
        <div class="content" aria-busy=${this.isDrawing ? "true" : "false"}>
          ${this.isOpen ? this.renderContent() : nothing}
        </div>
      </details>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ods-test-pictures": OdsTestPictures;
  }
}
