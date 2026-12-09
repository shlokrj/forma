import type { Answer, Entity, EntityType, ProjectModel } from "./api";

/** Sizes of the impact map, in pixels. */
export const MAP = { colW: 176, gapX: 48, nodeH: 46, rowH: 58 } as const;

export interface MapNode {
  id: string;
  /** The entity, or null for a changed doc or source file. */
  entity: Entity | null;
  label: string;
  col: number;
  x: number;
  y: number;
}

/** "and 12 more" at the foot of a column that was cut. */
export interface MapMore {
  col: number;
  count: number;
  x: number;
  y: number;
}

export interface MapEdge {
  id: string;
  from: MapNode;
  to: MapNode;
}

export interface AnswerMap {
  nodes: MapNode[];
  more: MapMore[];
  edges: MapEdge[];
  width: number;
  height: number;
}

const TYPE_ORDER: EntityType[] = [
  "feature",
  "component",
  "ui-component",
  "decision",
  "requirement",
  "task",
  "milestone",
  "event",
];

/**
 * The impact of a change as a map: what changed on the left, then what it reaches in columns by
 * steps away, joined by the relations the change spread along. Null for other answers.
 */
export function answerMap(model: ProjectModel, answer: Answer, perColumn = 7): AnswerMap | null {
  if (answer.query.kind !== "impact") return null;
  const target = answer.query.target;
  const byId = new Map(model.entities.map((e) => [e.id, e]));
  // A changed doc or file sits left of the entities it changes directly.
  const shift = target.kind === "entity" ? 0 : 1;

  const placed = new Map<string, { entity: Entity | null; label: string; col: number }>();
  if (target.kind === "entity") {
    const e = byId.get(target.id);
    if (!e) return null;
    placed.set(e.id, { entity: e, label: e.name, col: 0 });
  } else {
    placed.set(`file:${target.path}`, { entity: null, label: target.path, col: 0 });
  }
  for (const g of answer.groups) {
    for (const item of g.items) {
      if (item.ref.kind !== "entity" || placed.has(item.ref.id)) continue;
      const e = byId.get(item.ref.id);
      if (e) placed.set(e.id, { entity: e, label: item.label, col: item.depth + shift });
    }
  }
  if (placed.size < 2) return null;

  const columns = new Map<number, string[]>();
  for (const [id, p] of placed) columns.set(p.col, [...(columns.get(p.col) ?? []), id]);
  const rank = (id: string) => {
    const e = placed.get(id)!.entity;
    return e ? TYPE_ORDER.indexOf(e.type) : -1;
  };
  const tallest = Math.min(
    perColumn + 1,
    Math.max(...[...columns.values()].map((ids) => ids.length)),
  );
  const nodes: MapNode[] = [];
  const more: MapMore[] = [];
  for (const [col, ids] of [...columns.entries()].sort(([a], [b]) => a - b)) {
    ids.sort(
      (a, b) => rank(a) - rank(b) || placed.get(a)!.label.localeCompare(placed.get(b)!.label),
    );
    const shown = ids.length > perColumn + 1 ? ids.slice(0, perColumn) : ids;
    const rows = shown.length + (shown.length < ids.length ? 1 : 0);
    const top = ((tallest - rows) * MAP.rowH) / 2;
    const x = col * (MAP.colW + MAP.gapX);
    shown.forEach((id, row) => {
      const p = placed.get(id)!;
      nodes.push({ id, entity: p.entity, label: p.label, col, x, y: top + row * MAP.rowH });
    });
    if (shown.length < ids.length) {
      more.push({ col, count: ids.length - shown.length, x, y: top + shown.length * MAP.rowH });
    }
  }

  const at = new Map(nodes.map((n) => [n.id, n]));
  const edges: MapEdge[] = [];
  const lit = new Set(answer.highlight.relations);
  for (const r of model.relations) {
    if (!lit.has(r.id)) continue;
    const a = at.get(r.source);
    const b = at.get(r.target);
    if (!a || !b || a.col === b.col) continue;
    const [from, to] = a.col < b.col ? [a, b] : [b, a];
    edges.push({ id: r.id, from, to });
  }
  if (target.kind !== "entity") {
    const file = at.get(`file:${target.path}`)!;
    for (const n of nodes) if (n.col === 1) edges.push({ id: `file-${n.id}`, from: file, to: n });
  }

  const cols = Math.max(...nodes.map((n) => n.col)) + 1;
  return {
    nodes,
    more,
    edges,
    width: cols * MAP.colW + (cols - 1) * MAP.gapX,
    height: tallest * MAP.rowH - (MAP.rowH - MAP.nodeH),
  };
}
