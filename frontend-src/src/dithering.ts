import { makesColors } from "./color-settings";
import { definitionFor } from "./item-fields";
import { strings } from "./strings";
import { ancestors, findItem } from "./tree";
import type {
  Dashboard,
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
  if (!item) return;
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

/** What the choice does, and for "same as" what that is now. */
export const ditheringHelp = (item: StudioItem, scene: Scene): string => {
  const { now, help } = strings.dithering;
  if (!makesColors(scene.hasColorLibrary)) {
    return strings.colorSettings.fullColor.noLibrary;
  }
  const texts = ditheringOf(item, scene) === "inherit" ? now : help;
  if (isDithered(item, scene)) return texts.on;
  return isPhoto(item, scene) ? texts.photoOff : texts.off;
};
