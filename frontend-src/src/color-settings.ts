import { choiceField, DEFAULT } from "./sending-settings";
import { strings } from "./strings";
import type {
  Display,
  DitherMode,
  FullColorReason,
  OfferedSettings,
  StudioFormSchema,
} from "./types";

/** Whether a dashboard uses only native colors, and how its dots are placed. */

/** The fields of the form; a method that is not set is shown as the default. */
export interface ColorFormData {
  nativeColors: boolean;
  ditherMode?: string;
}

export const colorFormData = (display: Display): ColorFormData => ({
  nativeColors: usesNativeColors(display),
  ditherMode: display.ditherMode ?? DEFAULT,
});

/**
 * Whether Studio makes the colors, so that a display shows something readable for one it lacks.
 * `undefined` means that the panel could not ask.
 */
export const makesColors = (hasColorLibrary?: boolean): boolean =>
  hasColorLibrary !== false;

/**
 * Whether only native colors are used. Without the library Studio cannot do anything else, whatever
 * is stored.
 */
export const usesNativeColors = (
  display: Display,
  hasColorLibrary?: boolean
): boolean => !makesColors(hasColorLibrary) || display.nativeColors !== false;

const isDitherMode = (value = ""): value is DitherMode =>
  Object.hasOwn(strings.colorSettings.ditherModes, value);

/**
 * The display with the settings of the form. A method left to OpenDisplay is not there at all,
 * and neither is a switch that was turned on again. One that was written as on stays.
 */
export const withColorSettings = (
  display: Display,
  { nativeColors, ditherMode }: ColorFormData
): Display => {
  const next = { ...display };
  delete next.nativeColors;
  delete next.ditherMode;
  if (!nativeColors) next.nativeColors = false;
  else if (display.nativeColors) next.nativeColors = true;
  if (isDitherMode(ditherMode)) next.ditherMode = ditherMode;
  return next;
};

/** Without `offered` it is not known what OpenDisplay offers, so everything can be chosen. */
export const colorFields = (
  display: Display,
  offered?: OfferedSettings,
  canSwitch = true
): StudioFormSchema[] => {
  const text = strings.colorSettings;
  return [
    {
      name: "colors",
      type: "expandable",
      flatten: true,
      title: text.title,
      expanded: false,
      schema: [
        {
          name: "nativeColors",
          label: text.nativeColors,
          selector: { boolean: {} },
          disabled: !canSwitch,
        },
        choiceField(
          "ditherMode",
          text.ditherMode,
          text.ditherModes,
          display.ditherMode,
          offered?.ditherMode
        ),
      ],
    },
  ];
};

/** What Studio knows about who makes the colors of a dashboard. */
export interface ColorSituation {
  /** `undefined` if the panel could not ask. */
  hasColorLibrary?: boolean;
  /** Why the display of the dashboard gets full color, whatever its size. */
  displayReason?: FullColorReason | null;
  /** Whether OpenDisplay resizes the picture for that display. */
  isResized: boolean;
}

/** Why Studio cannot make the colors, one reason at a time; `undefined` if it can. */
export const fullColorText = ({
  hasColorLibrary,
  displayReason,
  isResized,
}: ColorSituation): string | undefined => {
  const { noLibrary, otherSize, ofDisplay } = strings.colorSettings.fullColor;
  if (hasColorLibrary === false) return noLibrary;
  if (displayReason) return ofDisplay[displayReason];
  return isResized ? otherSize : undefined;
};

/** Help for the fields of the section. What Studio cannot do replaces what the switch does. */
export const colorHelp =
  (display: Display, situation: ColorSituation) =>
  ({ name }: StudioFormSchema): string => {
    const { withNative, withAny, ditherModeHelp } = strings.colorSettings;
    if (name === "ditherMode") return ditherModeHelp;
    if (name !== "nativeColors") return "";
    const usual = display.nativeColors === false ? withAny : withNative;
    return fullColorText(situation) ?? usual;
  };
