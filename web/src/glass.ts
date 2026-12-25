/*
 * Liquid glass: what floats over the page bends what is behind it, like a pane with a rounded
 * rim. The middle is flat and shows the page as it is; toward the edge the rim curves away and
 * throws the light inward, by Snell's law at n = 1.5, with red bent a little more than blue.
 *
 * Each pane gets a displacement map drawn for its own size and corners, used by an SVG filter in
 * its `backdrop-filter`. Only Chromium bends a backdrop through an SVG filter; everywhere else the
 * stylesheet's frosted glass stays as it is. Panes of the same size share one filter.
 */

/** What floats over something else. Cards in the page itself are left as they are. */
export const LENSED = [
  ".glass:not(.next-card)",
  ".topbar",
  ".legend",
  ".react-flow__controls",
  ".inspector",
  ".feature-tour",
  ".front-start",
  ".home-chip",
].join(",");

/** How far the rim reaches in, at most, and how hard it bends, in CSS px. */
const BEZEL = 22;
const DEPTH = 2.4;
/** Red bends this much more than green, blue this much less. */
const SPLIT = 0.06;

/** The distance from p to a rounded box of half size (bx, by): negative inside. */
export function boxDistance(px: number, py: number, bx: number, by: number, r: number) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * How far a straight-down ray is turned where the rim is at x: 0 at the very edge, 1 where the
 * pane is flat. The rim is a squircle dome, steep at the edge and flat toward the middle.
 */
export function bend(x: number) {
  const i = 1 - Math.min(1, Math.max(0.012, x));
  const i3 = i * i * i;
  const slope = i3 / Math.pow(1 - i3 * i, 0.75);
  const a = Math.atan(slope);
  return Math.sin(a - Math.asin(Math.sin(a) / 1.5));
}
const MOST = bend(0);

/**
 * The displacement map for a pane, as RGBA rows: red and green carry where to look from, 128 for
 * nowhere else. Returns the pixels and the filter's scale, twice the farthest throw.
 */
export function lensMap(w: number, h: number, radius: number) {
  const bx = w / 2;
  const by = h / 2;
  const r = Math.min(radius, bx, by);
  const bezel = Math.min(BEZEL, r * 1.2 + 4, bx, by);
  const throwPx = bezel * DEPTH * MOST;
  // The way the rim faces is taken on a rounder box, so corners turn smoothly and don't crease.
  const round = Math.min(bx, by, r + bezel / 2);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = (y * w + x) * 4;
      const px = x + 0.5 - bx;
      const py = y + 0.5 - by;
      let dx = 0;
      let dy = 0;
      const inside = -boxDistance(px, py, bx, by, r);
      if (inside < bezel) {
        const e = 0.5;
        const gx = boxDistance(px + e, py, bx, by, round) - boxDistance(px - e, py, bx, by, round);
        const gy = boxDistance(px, py + e, bx, by, round) - boxDistance(px, py - e, bx, by, round);
        const len = Math.hypot(gx, gy) || 1;
        // Look inward from the rim: the edge shows what is a little further in.
        const m = bend(inside / bezel) / MOST;
        dx = (-gx / len) * m;
        dy = (-gy / len) * m;
      }
      data[at] = Math.round(128 + dx * 127);
      data[at + 1] = Math.round(128 + dy * 127);
      data[at + 2] = 128;
      data[at + 3] = 255;
    }
  }
  return { data, scale: Math.round(throwPx * 2 * 10) / 10 };
}

const SVG = "http://www.w3.org/2000/svg";

/** Only Chromium bends a backdrop through an SVG filter. */
export function canBend() {
  const ua = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } })
    .userAgentData;
  return Boolean(ua?.brands?.some((b) => b.brand === "Chromium"));
}

let defs: SVGDefsElement | null = null;
const made = new Map<string, string>();
const used = new WeakMap<Element, string>();

function filterFor(w: number, h: number, radius: number) {
  const key = `${w}x${h}r${radius}`;
  const known = made.get(key);
  if (known) return known;
  if (made.size >= 40) sweep();
  const id = `lens-${made.size}-${key}`;
  const { data, scale } = lensMap(w, h, radius);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.putImageData(new ImageData(data, w, h), 0, 0);

  const filter = document.createElementNS(SVG, "filter");
  filter.id = id;
  for (const [k, v] of Object.entries({
    x: "0",
    y: "0",
    width: `${w}`,
    height: `${h}`,
    filterUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  }))
    filter.setAttribute(k, v);
  const image = document.createElementNS(SVG, "feImage");
  for (const [k, v] of Object.entries({
    href: canvas.toDataURL(),
    x: "0",
    y: "0",
    width: `${w}`,
    height: `${h}`,
    preserveAspectRatio: "none",
    result: "map",
  }))
    image.setAttribute(k, v);
  filter.append(image);
  // One channel at a time, each bent by its own amount, then put back together.
  const channels = [
    ["r", 1 + SPLIT, "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"],
    ["g", 1, "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"],
    ["b", 1 - SPLIT, "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"],
  ] as const;
  for (const [c, k, matrix] of channels) {
    const move = document.createElementNS(SVG, "feDisplacementMap");
    move.setAttribute("in", "SourceGraphic");
    move.setAttribute("in2", "map");
    move.setAttribute("scale", `${scale * k}`);
    move.setAttribute("xChannelSelector", "R");
    move.setAttribute("yChannelSelector", "G");
    move.setAttribute("result", `${c}-moved`);
    const only = document.createElementNS(SVG, "feColorMatrix");
    only.setAttribute("in", `${c}-moved`);
    only.setAttribute("type", "matrix");
    only.setAttribute("values", matrix);
    only.setAttribute("result", c);
    filter.append(move, only);
  }
  const add = (a: string, b: string, result: string) => {
    const sum = document.createElementNS(SVG, "feComposite");
    for (const [k, v] of Object.entries({
      in: a,
      in2: b,
      operator: "arithmetic",
      k1: "0",
      k2: "1",
      k3: "1",
      k4: "0",
      result,
    }))
      sum.setAttribute(k, v);
    filter.append(sum);
  };
  add("r", "g", "rg");
  add("rg", "b", "lens");
  defs!.append(filter);
  made.set(key, id);
  return id;
}

/** Drops the filters no pane on the page uses any more. */
function sweep() {
  const live = new Set<string>();
  for (const el of document.querySelectorAll(LENSED)) {
    const k = used.get(el);
    if (k) live.add(k);
  }
  for (const [key, id] of made) {
    if (live.has(key)) continue;
    document.getElementById(id)?.remove();
    made.delete(key);
  }
}

function fit(el: Element) {
  const box = el.getBoundingClientRect();
  // The map follows the pane's own size; a moving or scaled pane keeps the one it had.
  const w = Math.round((el as HTMLElement).offsetWidth || box.width);
  const h = Math.round((el as HTMLElement).offsetHeight || box.height);
  if (w < 8 || h < 8 || w * h > 1_200_000) {
    (el as HTMLElement).style.removeProperty("--lens");
    used.delete(el);
    return;
  }
  const radius = Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  const key = `${w}x${h}r${radius}`;
  if (used.get(el) === key) return;
  const id = filterFor(w, h, radius);
  used.set(el, key);
  (el as HTMLElement).style.setProperty("--lens", `url(#${id})`);
}

/** Starts bending the backdrop of every floating pane, now and as they appear and change size. */
export function startGlass() {
  if (!canBend() || typeof ResizeObserver === "undefined") return;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";
  defs = document.createElementNS(SVG, "defs");
  svg.append(defs);
  document.body.append(svg);
  document.documentElement.dataset.lens = "";

  const sizes = new ResizeObserver((entries) => {
    for (const e of entries) fit(e.target);
  });
  const watched = new WeakSet<Element>();
  let queued = false;
  const scan = () => {
    queued = false;
    for (const el of document.querySelectorAll(LENSED)) {
      if (watched.has(el)) continue;
      watched.add(el);
      sizes.observe(el);
    }
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
}
