import type { TemplateResult } from "lit";
import { namedSentence } from "./named-sentence";
import { strings } from "./strings";
import type { WidgetDefinition, WidgetLoadError, WidgetOrigin } from "./types";

/** The one place that says whether the user added a package, and may remove it. */
export const belongsToUser = (
  found: WidgetDefinition | WidgetLoadError
): boolean => found.origin === "user";

/** Says where a package comes from: Studio, the user or another integration. */
export const originText = ({
  origin,
  originName,
}: WidgetOrigin): TemplateResult => {
  const { builtin, custom, fromIntegration } = strings.settings.widgets;
  if (originName !== undefined) {
    return namedSentence(fromIntegration, originName);
  }
  return namedSentence(() => (origin === "user" ? custom : builtin), "");
};

/** The folder of a package, which its ID decides. */
export const folderOf = (widgetId: string): string =>
  widgetId.replaceAll("-", "_");

/** Where a package is, for those who have to go there by hand. */
export const pathOf = (folder: string): string =>
  `/config/opendisplay_studio/widgets/${folder}`;
