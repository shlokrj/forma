/**
 * Where each plate of the Layers view sits. Plates are drawn in parallel projection (tilted 58°,
 * turned 38°, no perspective), so one step down is the same distance everywhere and the names
 * beside them can be plain, level text. The first and last plates never move: opening a layer
 * shares out the room between them, so every layer is always in view and can be picked.
 */
export const PLATE = { width: 460, height: 300 };
export const TILT = 58;
export const TURN = -38;

const rad = (deg: number) => (deg * Math.PI) / 180;
const [sin, cos, squash] = [Math.sin(rad(-TURN)), Math.cos(rad(-TURN)), Math.cos(rad(TILT))];
/** The plate's outline on screen, at scale 1. */
const OUTLINE = {
  width: PLATE.width * cos + PLATE.height * sin,
  height: (PLATE.width * sin + PLATE.height * cos) * squash,
};
/** The plate's right corner, from its middle: names line up with it. */
const CORNER_Y = ((PLATE.height * cos - PLATE.width * sin) / 2) * squash;

/** Room above the open plate: enough to see its whole surface. */
const OPEN = 204;
/** Room for a plate's shadow under the last one. */
const FOOT = 24;
const NAME_WIDTH = 190;
const NAME_GAP = 12;

export interface StackLayout {
  scale: number;
  /** The plates' middles. */
  x: number;
  ys: number[];
  /** Names beside the plates; null when there is no room for them. */
  names: { x: number; ys: number[] } | null;
}

export function stackLayout(opts: {
  count: number;
  /** The open layer, from 0. */
  open: number;
  width: number;
  height: number;
}): StackLayout {
  const { count, open, width, height } = opts;
  const closed = count > 5 ? 46 : 58;
  const span = count > 1 ? OPEN + (count - 2) * closed : 0;
  // The top plate needs no room above it, so the rest spread out evenly.
  const ys = Array.from({ length: count }, (_, i) =>
    open === 0
      ? (span / Math.max(1, count - 1)) * i
      : i < open
        ? i * closed
        : (i - 1) * closed + OPEN,
  );

  const named = width >= 560;
  const beside = named ? NAME_GAP + NAME_WIDTH : 0;
  const tall = span + OUTLINE.height + FOOT;
  const scale = Math.min(1.3, (width - beside - 24) / OUTLINE.width, (height - 24) / tall);
  const left = (width - beside - OUTLINE.width * scale) / 2;
  const top = (height - tall * scale) / 2;
  const middles = ys.map((y) => top + (OUTLINE.height / 2 + y) * scale);
  return {
    scale,
    x: left + (OUTLINE.width / 2) * scale,
    ys: middles,
    names: named
      ? {
          x: left + OUTLINE.width * scale + NAME_GAP,
          ys: middles.map((y) => y + CORNER_Y * scale),
        }
      : null,
  };
}
