import type { TemplateResult } from "lit";
import { namedSentence } from "./named-sentence";
import { strings } from "./strings";
import type { WidgetOrigin } from "./types";

/**
 * The one place that says whether the user added a package, and may remove it. Only an
 * integration has a name, and its domain can be `user`.
 */
export const belongsToUser = ({ origin, originName }: WidgetOrigin): boolean =>
  origin === "user" && originName === undefined;

/** Says where a package comes from: Studio, the user or another integration. */
export const originText = (found: WidgetOrigin): string | TemplateResult => {
  const { origin, originName } = found;
  const { builtin, custom, fromIntegration } = strings.settings.widgets;
  if (belongsToUser(found)) return custom;
  if (origin === "builtin" && originName === undefined) return builtin;
  // An origin that only a newer backend knows has no name here, but it is not Studio.
  return namedSentence(fromIntegration, originName ?? origin);
};

/** The folder of a package, which its ID decides. */
export const folderOf = (widgetId: string): string =>
  widgetId.replaceAll("-", "_");

/** Where a package is, for those who have to go there by hand. */
export const pathOf = (folder: string): string =>
  `/config/opendisplay_studio/widgets/${folder}`;
