import { strings } from "./strings";
import type { DisplayRule } from "./types";

/** What Studio itself refuses about the triggers of a rule, see `rules.py`. Pure functions. */

type Triggers = DisplayRule["triggers"];

const MOST = 10;
const MOST_BYTES = 16 * 1024;

/** The JSON of the backend has a space after each comma and colon between its values. */
const bytesOf = (triggers: Triggers): number => {
  const json = JSON.stringify(triggers);
  const withoutTexts = json.replace(/"(?:\\.|[^"\\])*"/g, "");
  const spaces = withoutTexts.replace(/[^,:]/g, "").length;
  return new TextEncoder().encode(json).length + spaces;
};

/** Why the triggers cannot be stored, or nothing. Home Assistant decides the rest. */
export const triggersFailure = (triggers: Triggers): string => {
  const { startMissing, startsOff, tooManyStarts, startTooLong } =
    strings.displays.rules.page;
  if (triggers.length === 0) return startMissing;
  if (triggers.length > MOST) return tooManyStarts(MOST);
  if (triggers.every(({ enabled }) => enabled === false)) return startsOff;
  return bytesOf(triggers) > MOST_BYTES ? startTooLong : "";
};
