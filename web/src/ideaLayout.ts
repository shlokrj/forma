import dagre from "@dagrejs/dagre";
import type { IdeaPart } from "./api";

export const PART_W = 152;
export const PART_H = 64;
/** Room around the drawing, for what a hovered card casts. */
const MARGIN = 8;

export interface PlacedPart {
  part: IdeaPart;
  x: number;
  y: number;
  /** How many steps in from the left, for drawing the map in order. */
  col: number;
  /** The name over one to three lines. */
  lines: string[];
}
export interface PartArrow {
  from: string;
  to: string;
  d: string;
  col: number;
}

/** The parts of an idea, left to right along what uses what. */
export function layoutParts(parts: readonly IdeaPart[]): {
  nodes: PlacedPart[];
  arrows: PartArrow[];
  w: number;
  h: number;
} {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 16, ranksep: 44, marginx: MARGIN, marginy: MARGIN });
  g.setDefaultEdgeLabel(() => ({}));
  for (const p of parts) g.setNode(p.name, { width: PART_W, height: PART_H });
  for (const p of parts) for (const u of p.uses) if (g.hasNode(u)) g.setEdge(p.name, u);
  dagre.layout(g);

  const columns = [...new Set(parts.map((p) => Math.round(g.node(p.name).x)))].sort(
    (a, b) => a - b,
  );
  const col = (name: string) => columns.indexOf(Math.round(g.node(name).x));
  const { width = 0, height = 0 } = g.graph();
  return {
    nodes: parts.map((part) => {
      const { x, y } = g.node(part.name);
      return {
        part,
        x: x - PART_W / 2,
        y: y - PART_H / 2,
        col: col(part.name),
        lines: wrapName(part.name),
      };
    }),
    arrows: g.edges().map((e) => ({
      from: e.v,
      to: e.w,
      d: curve(g.edge(e).points),
      col: Math.min(col(e.v), col(e.w)) + 1,
    })),
    w: Math.ceil(width),
    h: Math.ceil(height),
  };
}

/** A soft line through the points the layout gives, so it bends around cards in between. */
function curve(points: { x: number; y: number }[]): string {
  const at = (p: { x: number; y: number }) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  const last = points.length - 1;
  let d = `M${at(points[0]!)}`;
  for (let i = 1; i < last; i++) {
    const p = points[i]!;
    const next = points[i + 1]!;
    const end = i === last - 1 ? next : { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
    d += ` Q${at(p)} ${at(end)}`;
  }
  return last === 1 ? `${d} L${at(points[1]!)}` : d;
}

/** Characters of a name that fit on one line of a card. */
const LINE = 14;

/** A word too long for a line, in two where it has a capital: "LocationService". */
const pieces = (word: string) => (word.length > LINE ? word.split(/(?<=[a-z])(?=[A-Z])/) : [word]);

/** A name over at most three lines, cut with "…" past that. */
export function wrapName(name: string): string[] {
  const lines: string[] = [];
  for (const word of name.split(" ").flatMap(pieces)) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= LINE)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const cut = (l: string) => (l.length > LINE ? `${l.slice(0, LINE - 1).trimEnd()}…` : l);
  if (lines.length > 3) return [...lines.slice(0, 2).map(cut), cut(lines.slice(2).join(" "))];
  return lines.map(cut);
}
