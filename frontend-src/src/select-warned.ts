/** The button that selects what is hard to see, beside the text that says so. */

import { html, nothing, type TemplateResult } from "lit";
import { strings } from "./strings";
import type { RenderWarning } from "./types";
import { isContrastWarning } from "./warning-text";

/** Nothing for other warnings, or if `selected` has the element already. */
export const selectWarnedButton = (
  warning: RenderWarning,
  select: (itemId: string) => void,
  selected: string[] = []
): TemplateResult | typeof nothing => {
  if (!isContrastWarning(warning)) return nothing;
  const { itemId, itemName } = warning;
  if (selected.includes(itemId)) return nothing;
  return html`
    <ha-button
      slot="action"
      size="small"
      appearance="plain"
      aria-label=${strings.warnings.selectNamed(itemName)}
      @click=${() => select(itemId)}
    >
      ${strings.warnings.select}
    </ha-button>
  `;
};
