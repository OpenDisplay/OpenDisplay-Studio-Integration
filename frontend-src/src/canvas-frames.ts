import { isAutomatic, isContainer, withOffsets } from "./tree";
import type { StudioItem, ItemBounds } from "./types";

type Bounds = Record<string, ItemBounds>;

/** What a picture says about an item. An id can be called as something every object has. */
export const entryFor = <Value>(
  entries: Record<string, Value> | undefined,
  id: string
): Value | undefined =>
  entries && Object.hasOwn(entries, id) ? entries[id] : undefined;

const findFrames = (items: StudioItem[], pictured: Bounds): Bounds => {
  const frames = { ...pictured };
  let shift = { x: 0, y: 0 };
  for (const { item, offset, arranged } of withOffsets(items)) {
    const frame = entryFor(pictured, item.id);
    if (arranged) {
      if (frame) {
        const { x, y } = frame;
        frames[item.id] = { ...frame, x: x + shift.x, y: y + shift.y };
      }
    } else if (isContainer(item) && isAutomatic(item)) {
      const [x, y] = [offset.x + item.x, offset.y + item.y];
      shift = frame ? { x: x - frame.x, y: y - frame.y } : { x: 0, y: 0 };
      frames[item.id] = { x, y, width: item.width, height: item.height };
    }
  }
  return frames;
};

/**
 * The same calculation, done once for each picture and the elements that it was last asked
 * for. The canvas asks again for each frame it draws.
 */
export const keptPerPicture = <Result>(
  calculate: (items: StudioItem[], bounds: Bounds) => Result
): typeof calculate => {
  const known = new WeakMap<Bounds, { items: StudioItem[]; result: Result }>();
  return (items, bounds) => {
    const last = known.get(bounds);
    if (last?.items === items) return last.result;
    const result = calculate(items, bounds);
    known.set(bounds, { items, result });
    return result;
  };
};

/**
 * Where everything is on the canvas now. `pictured` is where the last picture had it. An
 * automatic container that was moved since then has taken along what is in it.
 */
export const canvasFrames = keptPerPicture(findFrames);
