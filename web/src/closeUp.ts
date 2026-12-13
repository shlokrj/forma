import type { Entity, EntityType, Relation } from "./api";
import { architectureGraph } from "./archGraph";
import { IMPACT_TYPES, type ModelIndex } from "./model";
import { KIND_KEY_ORDER, kindOfEntity } from "./kinds";

/** Kinds in the order they are listed: what the project does, what it is made of, and why. */
export const PART_ORDER: readonly EntityType[] = [
  "feature",
  "component",
  "ui-component",
  "decision",
];

export interface Part {
  entity: Entity;
  /** How many parts it is directly connected to. */
  links: number;
}

export interface Neighbor {
  entity: Entity;
  relation: Relation;
}

/** What relies on a part, and what it relies on, one step each way. */
export function neighbors(ix: ModelIndex, id: string): { users: Neighbor[]; uses: Neighbor[] } {
  const side = (dir: "in" | "out") => {
    const found = new Map<string, Neighbor>();
    for (const relation of ix[dir].get(id) ?? []) {
      const other = dir === "in" ? relation.source : relation.target;
      const entity = ix.byId.get(other);
      if (!entity || other === id || found.has(other)) continue;
      if (!IMPACT_TYPES.includes(relation.type) || !PART_ORDER.includes(entity.type)) continue;
      found.set(other, { entity, relation });
    }
    const rank = (n: Neighbor) => PART_ORDER.indexOf(n.entity.type);
    return [...found.values()].sort((a, b) => rank(a) - rank(b));
  };
  return { users: side("in"), uses: side("out") };
}

export interface PartGroup {
  /** The entity type, or for parts read from the code, their kind. */
  key: string;
  plural: string;
  parts: Part[];
}

/** Every part of the architecture by kind, the most connected first. */
export function partGroups(ix: ModelIndex): PartGroup[] {
  const all = architectureGraph(ix).entities.map((entity): Part => {
    const { users, uses } = neighbors(ix, entity.id);
    return { entity, links: new Set([...users, ...uses].map((n) => n.entity.id)).size };
  });
  const groups = new Map<string, PartGroup>();
  for (const p of all) {
    const k = kindOfEntity(p.entity);
    const g = groups.get(k.key) ?? { key: k.key, plural: k.plural, parts: [] };
    g.parts.push(p);
    groups.set(k.key, g);
  }
  return [...groups.values()]
    .sort((a, b) => KIND_KEY_ORDER.indexOf(a.key) - KIND_KEY_ORDER.indexOf(b.key))
    .map((g) => ({ ...g, parts: g.parts.sort((a, b) => b.links - a.links) }));
}

/** Where to start when nothing is picked: the component most things hang on. */
export function startingPart(groups: PartGroup[]): Entity | null {
  const components = groups.find((g) => g.key === "component");
  const best = (components ? [components] : groups)
    .flatMap((g) => g.parts)
    .reduce<Part | null>((a, b) => (a && a.links >= b.links ? a : b), null);
  return best?.entity ?? null;
}

/** A line of Markdown as plain words, to quote beside the diagram. */
export function plainText(markdown: string): string {
  return markdown
    .split("\n")
    .filter((l) => !/^\s*(```|~~~|\|?[\s:|-]+\|?\s*$)/.test(l))
    .map((l) =>
      l
        .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+(\[[ xX]\]\s+)?/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__|`)/g, "")
        .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
        .replace(/\s*\|\s*/g, ", ")
        .trim(),
    )
    .filter(Boolean)
    .join(" ");
}

/** The first paragraph under a heading, or the text itself when it has none. */
export function firstParagraph(markdown: string): string {
  const paragraphs = markdown
    .replace(/(```|~~~)[\s\S]*?(\1|$)/g, "")
    .split(/\n\s*\n|\n(?=#)|(?<=^#.*)\n/m)
    .map((p) => p.trim());
  return plainText(paragraphs.find((p) => p && !p.startsWith("#") && !p.startsWith("|")) ?? "");
}

/** What a section says first, for a part the docs give no one-line description of. */
export const introFrom = (content: string, first: number, last: number): string =>
  firstParagraph(
    content
      .split("\n")
      .slice(first - 1, last)
      .join("\n"),
  ) || quoteFrom(content, first, first);

/** What to quote from these lines: their words, or, when they are only a heading, what follows it. */
export function quoteFrom(content: string, first: number, last: number): string {
  const lines = content.split("\n");
  const quoted = lines.slice(first - 1, last);
  const only = quoted.filter((l) => l.trim());
  if (only.length !== 1 || !/^#{1,6}\s/.test(only[0]!)) return plainText(quoted.join("\n"));
  const rest = lines.slice(last);
  const next = rest.findIndex((l) => /^#{1,6}\s/.test(l));
  return firstParagraph(rest.slice(0, next < 0 ? undefined : next).join("\n"));
}

const ROW = 52;
const ROW_GAP = 8;
/** Room for a column's title above its rows and its pager below them. */
const HEAD = 34;
const PAGER = 44;
const CARD_H = 216;
const WORDS_H = 148;
const CARD_GAP = 12;
const MOST_ROWS = 8;

export interface Column {
  x: number;
  width: number;
  /** Top of the title; rows start HEAD below it. */
  top: number;
  rowYs: number[];
  /** One arrow per row, pointing from what uses to what is used. */
  paths: string[];
}

export interface CloseUpLayout {
  /** Rows a column shows at once. */
  rows: number;
  users: Column;
  uses: Column;
  card: { x: number; y: number; width: number; height: number };
  /** The docs' words for the connection pointed at, under the card. */
  words: { y: number; height: number };
}

/** Rows that fit one above the other in this height. */
export const rowsThatFit = (height: number) =>
  Math.max(3, Math.min(MOST_ROWS, Math.floor((height - HEAD - PAGER + ROW_GAP) / (ROW + ROW_GAP))));

/**
 * Places the part in the middle, what uses it on the left and what it uses on the right, so that
 * every arrow points rightwards. The card never moves from one part to the next, and a column
 * keeps the height of a full page, so paging through it moves nothing either.
 */
export function closeUpLayout(opts: {
  width: number;
  height: number;
  users: number;
  uses: number;
}): CloseUpLayout {
  const { width, height } = opts;
  const rows = rowsThatFit(height);
  const cardW = Math.round(Math.min(300, Math.max(220, width * 0.31)));
  const colW = Math.round(Math.min(260, Math.max(170, width * 0.26)));
  const gap = Math.min(150, (width - cardW - 2 * colW) / 2);
  const card = {
    x: (width - cardW) / 2,
    y: Math.max(0, (height - CARD_H - CARD_GAP - WORDS_H) / 2),
    width: cardW,
    height: CARD_H,
  };
  const anchorY = card.y + CARD_H / 2;

  const column = (count: number, left: boolean): Column => {
    const n = Math.min(count, rows);
    const tall = n * (ROW + ROW_GAP) - ROW_GAP;
    const x = left ? card.x - gap - colW : card.x + cardW + gap;
    // Centred on the card where there is room, so one or two rows sit right beside it.
    const first = Math.max(HEAD, Math.min(anchorY - tall / 2, height - PAGER - tall));
    const rowYs = Array.from({ length: n }, (_, i) => first + i * (ROW + ROW_GAP));
    const paths = rowYs.map((y) => {
      const [x1, y1, x2, y2] = left
        ? [x + colW, y + ROW / 2, card.x - 7, anchorY]
        : [card.x + cardW, anchorY, x - 7, y + ROW / 2];
      const mid = (x1 + x2) / 2;
      return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
    });
    return { x, width: colW, top: first - HEAD, rowYs, paths };
  };

  return {
    rows,
    users: column(opts.users, true),
    uses: column(opts.uses, false),
    card,
    words: { y: card.y + CARD_H + CARD_GAP, height: WORDS_H },
  };
}
