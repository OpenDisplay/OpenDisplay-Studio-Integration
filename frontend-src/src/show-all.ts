import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { strings } from "./strings";

/** Shows the first rows of a list, and all of them once the user asks for that. */
export class ShowAll {
  private readonly host: LitElement;
  private readonly first: number;
  private isOn = false;

  public constructor(host: LitElement, first: number) {
    this.host = host;
    this.first = first;
  }

  public shows(place: number): boolean {
    return this.isOn || place < this.first;
  }

  /** The list can get shorter, and the focus must not be lost with the button. */
  public get hasFocus(): boolean {
    const focused = this.host.shadowRoot?.activeElement;
    return focused?.classList.contains("toggle") ?? false;
  }

  private toggle(): void {
    this.isOn = !this.isOn;
    this.host.requestUpdate();
  }

  /** `about` is for a screen reader, because a page can have several of these buttons. */
  public renderButton(
    count: number,
    about: string
  ): TemplateResult | typeof nothing {
    const isNeeded = count > this.first || (this.isOn && count > 0);
    if (!isNeeded && !this.hasFocus) return nothing;
    const { showAll, showFewer } = strings.displays.sends;
    const label = this.isOn ? showFewer : showAll(count);
    return html`
      <button
        class="text-button toggle"
        aria-expanded=${this.isOn ? "true" : "false"}
        aria-label=${`${label}: ${about}`}
        @click=${() => this.toggle()}
        @blur=${() => this.host.requestUpdate()}
      >
        ${label}
      </button>
    `;
  }
}
