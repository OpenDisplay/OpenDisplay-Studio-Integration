import { html, nothing, type TemplateResult } from "lit";
import type { SendRow } from "./last-sends";

/** Parts that the pages in the settings of a display have in common. They draw no empty text. */

export const renderAlert = (
  type: "error" | "warning",
  text: string,
  id = ""
): TemplateResult | typeof nothing => {
  if (!text) return nothing;
  return html`
    <ha-alert id=${id || nothing} alert-type=${type}>${text}</ha-alert>
  `;
};

/** A button that solves a problem. `name` is for a screen reader and contains the text. */
export const renderAnswer = (
  text: string,
  press: () => void,
  name = text
): TemplateResult => html`
  <button type="button" class="change" aria-label=${name} @click=${press}>
    ${text}
  </button>
`;

export const renderHelp = (text: string): TemplateResult | typeof nothing => {
  if (!text) return nothing;
  return html`
    <p class="field-help">${text}</p>
  `;
};

/** What became of a send. `sendStyles` go with it. */
export const renderSendRow = ({
  at,
  dashboard,
  time,
  sentence,
  note,
}: SendRow): TemplateResult => html`
  <p class="what">
    <span class="dashboard">${dashboard}</span>
    <time datetime=${at}>${time}</time>
  </p>
  <p>${sentence}</p>
  ${
    note
      ? html`
          <p class="note">${note}</p>
        `
      : nothing
  }
`;
