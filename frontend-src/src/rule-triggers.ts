import { strings } from "./strings";
import type { DisplayRule } from "./types";

/** What Studio itself refuses about the triggers of a rule, see `rules.py`. Pure functions. */

type Triggers = DisplayRule["triggers"];

const MOST = 10;
const MOST_BYTES = 16 * 1024;

/** The JSON that the backend measures is a little longer, so near the limit only that decides. */
const bytesOf = (triggers: Triggers): number =>
  new TextEncoder().encode(JSON.stringify(triggers)).length;

/** Why the triggers cannot be stored, or nothing. Home Assistant decides the rest. */
export const triggersFailure = (triggers: Triggers): string => {
  const { startMissing, startsOff, tooManyStarts, startTooLong } =
    strings.displays.rules.page;
  if (triggers.length === 0) return startMissing;
  if (triggers.length > MOST) return tooManyStarts(MOST);
  if (triggers.every(({ enabled }) => enabled === false)) return startsOff;
  return bytesOf(triggers) > MOST_BYTES ? startTooLong : "";
};
