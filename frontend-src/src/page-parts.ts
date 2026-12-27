import { html, nothing, type TemplateResult } from "lit";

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

export const renderHelp = (text: string): TemplateResult | typeof nothing => {
  if (!text) return nothing;
  return html`
    <p class="field-help">${text}</p>
  `;
};
