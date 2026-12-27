import { fits } from "./display-schedules";
import { touchesIn, touchName } from "./rule-triggers";
import { strings } from "./strings";
import { SWIPES } from "./touch-mark";
import { allItems } from "./tree";
import type {
  Dashboard,
  DisplayButton,
  DisplayRule,
  Move,
  ScheduledDisplay,
} from "./types";

/** How a tap on a touch area or a swipe starts a rule. These are pure functions. */

export const areaNamesIn = ({ items }: Dashboard): string[] =>
  allItems(items).flatMap(({ touch }) => touch?.name ?? []);

/** The touch areas that a display can show, each with the dashboards that it is on. */
export const areaStarts = (
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): DisplayButton[] => {
  const { touchEntityId: entityId } = display;
  if (!entityId) return [];
  const fitting = dashboards.filter((one) => fits(one, display));
  const areas = new Set(fitting.flatMap(areaNamesIn));
  return [...areas].map((area) => {
    const places = fitting.filter((one) => areaNamesIn(one).includes(area));
    const names = places.map(({ name }) => name).join(", ");
    return { entityId, name: `${area} (${names})`, pressType: area };
  });
};

export const swipeStarts = ({
  touchEntityId: entityId,
}: ScheduledDisplay): DisplayButton[] =>
  entityId
    ? SWIPES.map((one) => ({ entityId, name: touchName(one), pressType: one }))
    : [];

/** Where a swipe usually leads in a list, as if the finger turned a page. */
export const SWIPE_MOVES = new Map<string, Move>([
  ["swipe_left", "next"],
  ["swipe_right", "previous"],
]);

/** That a rule waits for touch areas which no dashboard has any more, or nothing. */
export const missingAreas = (
  triggers: DisplayRule["triggers"],
  display: ScheduledDisplay,
  dashboards: Dashboard[]
): string => {
  // Which dashboards fit a display is unknown until it was reached.
  if (display.width === null) return "";
  const known = areaStarts(display, dashboards).map((one) => one.pressType);
  const names = triggers
    .flatMap((trigger) => touchesIn(trigger, display))
    .filter((name) => ![...SWIPES, ...known].includes(name));
  return [...new Set(names)].map(strings.touch.missing).join(" ");
};
