import type { Swatch } from "./kinds";

type Point = readonly [number, number];

/** One page of Markdown on the home page, and the card it becomes on the map. */
export interface Sheet {
  name: string;
  kind: "component" | "feature";
  swatch: Swatch;
  file: string;
  lines: string[];
  uses: string[];
  /** Where it floats at first, in parts of the window from its middle, and how it is turned. */
  from: { x: number; y: number; z: number; turn: number; tip: number };
  /** Where its card lands, in pixels from the map's middle. */
  map: Point;
  phone: Point;
}

export const NODE = { map: { w: 176, h: 72 }, phone: { w: 156, h: 64 } } as const;
export const SHEET_H = 226;

export const SHEETS: Sheet[] = [
  {
    name: "Name the birds",
    kind: "feature",
    swatch: "apricot",
    file: "spec.md",
    lines: ["- [x] List every bird", "- [x] Say when it sang", "- [ ] Fix a wrong name"],
    uses: ["Server"],
    from: { x: -0.4, y: -0.25, z: 40, turn: -11, tip: 16 },
    map: [-375, -72],
    phone: [-86, -204],
  },
  {
    name: "Web app",
    kind: "component",
    swatch: "sky",
    file: "architecture.md",
    lines: ["Upload a recording and", "read what was in it.", "Uses the **server**."],
    uses: ["Server"],
    from: { x: -0.37, y: 0.3, z: 90, turn: 9, tip: -14 },
    map: [-375, 72],
    phone: [86, -204],
  },
  {
    name: "Server",
    kind: "component",
    swatch: "sky",
    file: "architecture.md",
    lines: ["Puts uploads in the", "**job queue**, answers", "from the **database**."],
    uses: ["Job queue", "Database"],
    from: { x: 0.4, y: -0.27, z: 60, turn: 10, tip: 15 },
    map: [-125, 0],
    phone: [0, -102],
  },
  {
    name: "Job queue",
    kind: "component",
    swatch: "sky",
    file: "architecture.md",
    lines: ["Holds recordings until", "the **bird model** is", "free. Tries twice."],
    uses: ["Bird model"],
    from: { x: -0.49, y: 0.04, z: -160, turn: 7, tip: 24 },
    map: [125, -84],
    phone: [-86, 0],
  },
  {
    name: "Database",
    kind: "component",
    swatch: "sky",
    file: "architecture.md",
    lines: ["People, recordings", "and the birds in them.", "Postgres."],
    uses: [],
    from: { x: 0.38, y: 0.29, z: 100, turn: -8, tip: -16 },
    map: [125, 84],
    phone: [86, 0],
  },
  {
    name: "Bird model",
    kind: "component",
    swatch: "sky",
    file: "architecture.md",
    lines: ["Names each bird and", "how sure it is. Reads", "from **recordings**."],
    uses: ["Recordings"],
    from: { x: 0.5, y: 0.02, z: -160, turn: -9, tip: 22 },
    map: [375, -84],
    phone: [-86, 102],
  },
  {
    name: "Recordings",
    kind: "component",
    swatch: "sky",
    file: "architecture.md",
    lines: ["The audio files. Kept", "for 30 days, then", "deleted."],
    uses: [],
    from: { x: 0.27, y: 0.52, z: -80, turn: 14, tip: -20 },
    map: [375, 84],
    phone: [86, 102],
  },
];

/** An arrow between two cards: side to side, or top to bottom when one is under the other. */
export function connect(a: Point, b: Point, size: { w: number; h: number }): string {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  if (Math.abs(dx) < size.w) {
    const s = Math.sign(dy);
    const [y1, y2] = [a[1] + (s * size.h) / 2, b[1] - (s * size.h) / 2];
    const mid = (y1 + y2) / 2;
    return `M${a[0]},${y1} C${a[0]},${mid} ${b[0]},${mid} ${b[0]},${y2}`;
  }
  const s = Math.sign(dx);
  const [x1, x2] = [a[0] + (s * size.w) / 2, b[0] - (s * size.w) / 2];
  const mid = (x1 + x2) / 2;
  return `M${x1},${a[1]} C${mid},${a[1]} ${mid},${b[1]} ${x2},${b[1]}`;
}

/** The map's size in a window, and how far under its middle it sits, clear of the words above. */
export function fitMap(width: number, height: number, narrow: boolean) {
  if (!narrow) {
    const scale = Math.min(1.2, (width - 80) / 940, (height - 280) / 270);
    return { scale: Math.max(0.5, scale), down: height * 0.08 };
  }
  const words = 250;
  const room = height - words - 20;
  return {
    scale: Math.max(0.5, Math.min(1, width / 390, room / 472)),
    down: words + room / 2 - height / 2,
  };
}
