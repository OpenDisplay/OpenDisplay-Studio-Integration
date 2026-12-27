import { activeEntries, scheduleOf } from "./display-schedules";
import { isUsable, ruleName, targetOf } from "./display-rules";
import { strings } from "./strings";
import * as api from "./studio-api";
import type { DisplaysNews, HomeAssistant, ScheduledDisplay } from "./types";

/** What the user has to know before changes of an AI assistant go into a Ready dashboard. */
export interface AssistantSave {
  body: string;
  /** The displays that show the dashboard by themselves, each with the reason. */
  names: string[];
}

/** Why a display shows a dashboard by itself; empty if it does not. */
const reasonsOf = (
  display: ScheduledDisplay,
  dashboardId: string
): string[] => {
  const text = strings.assistantSave;
  const isUsual = scheduleOf(display).dashboardId === dashboardId;
  const isInList = activeEntries(display).some(
    (entry) => entry.dashboardId === dashboardId
  );
  const rules = display.rules.filter(
    (rule) =>
      isUsable(rule) &&
      rule.enabled &&
      targetOf(rule).dashboardId === dashboardId
  );
  return [
    ...(isUsual ? [text.usual] : []),
    ...(isInList ? [text.inList] : []),
    ...rules.map((rule) => text.rule(ruleName(rule))),
  ];
};

export const affectedDisplays = (
  displays: ScheduledDisplay[],
  dashboardId: string
): string[] =>
  displays.flatMap((display) => {
    const reasons = reasonsOf(display, dashboardId);
    return reasons.length > 0
      ? [`${display.name} (${reasons.join(", ")})`]
      : [];
  });

/** Asks once, because the editor does not need to know the displays otherwise. */
const readDisplays = async (hass: HomeAssistant): Promise<DisplaysNews> => {
  let tell: (news: DisplaysNews) => void = () => undefined;
  const first = new Promise<DisplaysNews>((resolve) => {
    tell = resolve;
  });
  const stop = await api.subscribeDisplays(hass.connection, tell);
  const news = await first;
  stop().catch(() => undefined);
  return news;
};

export const assistantSave = async (
  hass: HomeAssistant,
  dashboardId: string
): Promise<AssistantSave> => {
  const text = strings.assistantSave;
  const news = await readDisplays(hass).catch(() => undefined);
  if (!news || news.error) return { body: text.unknown, names: [] };
  const names = affectedDisplays(news.displays, dashboardId);
  return { body: names.length > 0 ? text.shown : text.notShown, names };
};
