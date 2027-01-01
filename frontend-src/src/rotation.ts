import type {
  DebugGridPrimitive,
  ItemBounds,
  Primitive,
  StudioItem,
} from "./types";

/** A position in pixels, on the display or on the screen. */
export interface Position {
  x: number;
  y: number;
}

/** The field a turn is stored in. */
export const ROTATION_KEY = "rotation";

/** Shift snaps the turn to multiples of this many degrees. */
export const SNAP_DEGREES = 15;

/** This many degrees from a quarter turn or closer, the round handle stops there. */
const STOP_DEGREES = 5;

/** A quarter turn, in degrees. */
export const QUARTER = 90;
const HALF_TURN = 180;
const FULL_TURN = 360;
/** The turns that an Inklet or a container stores. */
export const QUARTER_TURNS = [90, 180, 270] as const;

/** The pivot the backend reported for an item, with the box it measured at the time. */
export interface ReportedPivot {
  pivot: Position;
  box: ItemBounds;
}

/** A primitive the renderer can turn: every one but the debug grid. */
export type TurnablePrimitive = Exclude<Primitive, DebugGridPrimitive>;

export const isTurnable = (
  primitive: Primitive
): primitive is TurnablePrimitive => primitive.type !== "debug_grid";

/** How far an item is turned clockwise, in degrees; 0 for one that is not. */
export const rotationOf = (item: StudioItem): number => {
  if (item.kind !== "primitive" || !isTurnable(item.primitive)) return 0;
  return item.primitive.rotation ?? 0;
};

/** The stored angle of an item, without those of the containers around it. */
export const ownRotation = (item: StudioItem): number =>
  item.kind === "primitive" ? rotationOf(item) : (item.rotation ?? 0);

/** Whether an element has an angle of its own, also one that a template sets. */
export const isTurned = (item: StudioItem): boolean =>
  ownRotation(item) !== 0 || item.expressions?.[ROTATION_KEY] !== undefined;

export const centerOf = (box: ItemBounds): Position => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/**
 * The point a primitive turns about, from the middle of its ink. For a quarter turn that lies
 * half a pixel off in just one direction, the backend takes a whole pixel (`pivots.py`).
 */
export const turningPoint = (middle: Position, degrees: number): Position => {
  const isQuarter = Math.abs(degrees % HALF_TURN) === QUARTER;
  if (!isQuarter || (middle.x + middle.y) % 1 === 0) return middle;
  return { x: Math.floor(middle.x), y: Math.floor(middle.y) };
};

/** The middle of whole pixels is a whole or a half one. */
const halfPixel = (value: number): number => Math.round(value * 2) / 2;

/**
 * The point an item turns about. The renderer turns an element about the middle of what
 * it drew, which is not always the middle of its box (a line of text has room above
 * and below its letters); the backend reports where that is. The report is a little
 * old once the item has moved, so only its distance from the box's middle is kept. It grows
 * with the box, which is only close for an arc or an icon: the next picture can move them by a
 * few pixels. Without a report it is the exact middle, as the renderer turns an Image or a Plot.
 * `degrees` is the angle of the item itself.
 */
export const pivotOf = (
  box: ItemBounds,
  reported?: ReportedPivot,
  degrees = 0
): Position => {
  const center = centerOf(box);
  if (!reported) return center;
  const { pivot, box: drawn } = reported;
  const reportedCenter = centerOf(drawn);
  const grownX = box.width / Math.max(1, drawn.width);
  const grownY = box.height / Math.max(1, drawn.height);
  const middle = {
    x: halfPixel(center.x + (pivot.x - reportedCenter.x) * grownX),
    y: halfPixel(center.y + (pivot.y - reportedCenter.y) * grownY),
  };
  return turningPoint(middle, degrees);
};

/** Where the pivot lies inside the box, in percent, for a CSS `transform-origin`. */
export const originPercent = (box: ItemBounds, pivot: Position): Position => ({
  x: box.width > 0 ? ((pivot.x - box.x) / box.width) * 100 : 50,
  y: box.height > 0 ? ((pivot.y - box.y) / box.height) * 100 : 50,
});

/** An angle from 0 up to 359 degrees; `%` alone keeps a negative one negative. */
export const positive = (degrees: number): number =>
  ((degrees % FULL_TURN) + FULL_TURN) % FULL_TURN;

/** An angle in degrees brought to -180 … 180, which is how a turn is stored. */
export const wrapDegrees = (degrees: number): number => {
  const wrapped =
    ((((degrees + HALF_TURN) % FULL_TURN) + FULL_TURN) % FULL_TURN) - HALF_TURN;
  return wrapped === -HALF_TURN ? HALF_TURN : wrapped;
};

const angleTo = (from: Position, to: Position): number =>
  (Math.atan2(to.y - from.y, to.x - from.x) * HALF_TURN) / Math.PI;

/**
 * Where the round handle comes to rest: only at quarter turns, at steps of `SNAP_DEGREES`, at
 * whole degrees with a stop at each quarter turn, or at any whole degree.
 */
export type TurnSnap = "quarters" | "steps" | "stops" | "free";

const nearest = (degrees: number, step: number): number =>
  Math.round(degrees / step) * step;

const snapped = (degrees: number, snap: TurnSnap): number => {
  if (snap === "steps") return nearest(degrees, SNAP_DEGREES);
  const quarter = nearest(degrees, QUARTER);
  if (snap === "quarters") return quarter;
  const stops = snap === "stops" && Math.abs(degrees - quarter) <= STOP_DEGREES;
  return stops ? quarter : Math.round(degrees);
};

/**
 * The turn an item gets when the pointer that took hold at `grabbed` is at `pointer`,
 * both on screen, about the pivot on screen.
 */
export const turnByPointer = (
  startRotation: number,
  pivot: Position,
  grabbed: Position,
  pointer: Position,
  snap: TurnSnap
): number => {
  const added = angleTo(pivot, pointer) - angleTo(pivot, grabbed);
  // Back at the start, no snapping may change what was there.
  if (wrapDegrees(Math.round(added)) === 0) return startRotation;
  return wrapDegrees(snapped(startRotation + added, snap));
};

/** A turn as it is stored: no turn at all is `null`, so the renderer is not told one. */
export const storedRotation = (degrees: number): number | null =>
  degrees === 0 ? null : degrees;

/** The item turned to `degrees`. An Inklet and a container store no turn when upright. */
export const withRotation = <Item extends StudioItem>(
  item: Item,
  degrees: number
): Item => {
  const turned = structuredClone(item);
  if (turned.kind === "primitive") {
    if (!isTurnable(turned.primitive)) return item;
    turned.primitive.rotation = storedRotation(degrees);
    return turned;
  }
  // Not deleted: the field keeps its place, so a turn all the way round changes nothing.
  turned.rotation = QUARTER_TURNS.find((turn) => turn === positive(degrees));
  return turned;
};

export const turnedRight = <Item extends StudioItem>(item: Item): Item =>
  withRotation(item, wrapDegrees(ownRotation(item) + QUARTER));
