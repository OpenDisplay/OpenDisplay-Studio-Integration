import { strings } from "./strings";
import type {
  Display,
  HaFormSchema,
  OfferedSettings,
  RefreshMode,
  StudioFormSchema,
} from "./types";

/** How the display refreshes when Studio sends. */

/** Stands for "not set", which a list cannot show. It is only in the form, never stored. */
export const DEFAULT = "default";

const SECTION = "sending";

/** The field of the form; what is not a value of the setting means the default. */
export interface SendingFormData {
  refreshMode?: string;
}

export const sendingFormData = (display: Display): SendingFormData => ({
  refreshMode: display.refreshMode ?? DEFAULT,
});

const isRefreshMode = (value = ""): value is RefreshMode =>
  Object.hasOwn(strings.sending.refreshModes, value);

/** The display with the setting of the form; one left to OpenDisplay is not there at all. */
export const withSendingSettings = (
  display: Display,
  { refreshMode }: SendingFormData
): Display => {
  const next = { ...display };
  delete next.refreshMode;
  if (isRefreshMode(refreshMode)) next.refreshMode = refreshMode;
  return next;
};

/** The default, what is offered, and the value that is set even if it is not offered. */
export const choiceField = (
  name: keyof OfferedSettings,
  label: string,
  names: Record<string, string>,
  chosen?: string,
  offered = Object.keys(names)
): HaFormSchema => {
  const { byDefault, notOffered } = strings.sending;
  const modes = Object.entries(names)
    .filter(([value]) => offered.includes(value) || value === chosen)
    .map(([value, text]) => ({
      value,
      label: offered.includes(value) ? text : notOffered(text),
    }));
  return {
    name,
    label,
    required: true,
    selector: {
      select: {
        mode: "dropdown",
        options: [{ value: DEFAULT, label: byDefault }, ...modes],
      },
    },
  };
};

/** Without `offered` it is not known what OpenDisplay offers, so everything can be chosen. */
export const sendingFields = (
  display: Display,
  offered?: OfferedSettings
): StudioFormSchema[] => {
  const text = strings.sending;
  return [
    {
      name: SECTION,
      type: "expandable",
      flatten: true,
      title: text.title,
      expanded: false,
      schema: [
        choiceField(
          "refreshMode",
          text.refreshMode,
          text.refreshModes,
          display.refreshMode,
          offered?.refreshMode
        ),
      ],
    },
  ];
};

/** The help of the section and its field; empty for any other field. */
export const sendingHelp = (name: string): string => {
  const { help, refreshModeHelp } = strings.sending;
  const texts: Record<string, string> = {
    [SECTION]: help,
    refreshMode: refreshModeHelp,
  };
  return texts[name] ?? "";
};
