import { fullColorText } from "./color-settings";
import { colorSituation, linkedDevice } from "./display-choice";
import { definitionFor } from "./item-fields";
import { strings } from "./strings";
import { ancestors, findItem } from "./tree";
import type {
  Dashboard,
  Display,
  DisplayDevice,
  DitheringChoice,
  PrimitiveDefinition,
  PrimitiveField,
  StudioItem,
} from "./types";

/** Whether an element is made of dots; the closest setting counts, as in `flatten.py`. */

export const DITHERING_CHOICES: DitheringChoice[] = ["inherit", "on", "off"];

interface Scene {
  dashboard: Dashboard;
  primitives: PrimitiveDefinition[];
  devices?: DisplayDevice[];
  hasColorLibrary?: boolean;
}

export const ditheringField = (): PrimitiveField => ({
  key: "dithering",
  label: strings.dithering.label,
  shape: "enum",
  section: "appearance",
  options: DITHERING_CHOICES,
  optionLabels: strings.dithering.choices,
});

const isPhoto = (item: StudioItem, { primitives }: Scene): boolean =>
  item.kind === "primitive" &&
  definitionFor(item, primitives)?.dithering === true;

/** The setting of an item, or what its kind starts with. */
export const ditheringOf = (item: StudioItem, scene: Scene): DitheringChoice =>
  item.dithering ?? (isPhoto(item, scene) ? "on" : "inherit");

/** Stores nothing if the item starts with the choice. */
export const setDithering = (
  scene: Scene,
  itemId: string,
  choice: DitheringChoice
): void => {
  const item = findItem(scene.dashboard.items, itemId);
  if (!item || item.locked) return;
  delete item.dithering;
  if (ditheringOf(item, scene) !== choice) item.dithering = choice;
};

const isDithered = (item: StudioItem, scene: Scene): boolean => {
  const { items, display } = scene.dashboard;
  const closest = [item, ...ancestors(items, item.id)]
    .map((part) => ditheringOf(part, scene))
    .find((choice) => choice !== "inherit");
  return closest ? closest === "on" : display.nativeColors === false;
};

type ColorContext = Pick<Scene, "devices" | "hasColorLibrary">;

const fullColorReason = (
  display: Display,
  { devices, hasColorLibrary }: ColorContext
) => fullColorText(colorSituation(display, devices, hasColorLibrary));

export const displayOffersShades = (
  display: Display,
  context: ColorContext
): boolean => {
  const device = linkedDevice(display, context.devices);
  return (
    display.nativeColors !== false &&
    (!device || device.palette === display.palette) &&
    !fullColorReason(display, context)
  );
};

export const offersShades = (item: StudioItem, scene: Scene): boolean =>
  displayOffersShades(scene.dashboard.display, scene) &&
  !isDithered(item, scene);

export const offersFillShades = (
  item: StudioItem,
  field: PrimitiveField,
  scene: Scene
): boolean => {
  if (field.colorUse !== "fill") return false;
  if (item.kind === "primitive" && field.colorUseWith) {
    const values: Record<string, unknown> = { ...item.primitive };
    for (const key of Object.keys(field.colorUseWith)) {
      if (values[key] || key in (item.expressions ?? {})) return false;
    }
  }
  return offersShades(item, scene);
};

/** What the choice does, and for "same as" what that is now. */
export const ditheringHelp = (item: StudioItem, scene: Scene): string => {
  const { colorSettings, dithering } = strings;
  const { display } = scene.dashboard;
  const fullColor = fullColorReason(display, scene);
  if (fullColor) return fullColor;
  if (display.ditherMode === "none") return colorSettings.ditherModeHelp;
  const isInherited = ditheringOf(item, scene) === "inherit";
  const texts = isInherited ? dithering.now : dithering.help;
  if (isDithered(item, scene)) return texts.on;
  return isPhoto(item, scene) ? texts.photoOff : texts.off;
};
