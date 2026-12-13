import dagre from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { Entity, EntityType, Relation, RelationType } from "./api";
import type { ModelIndex } from "./model";

/** Entity types that make up the architecture. */
export const ARCH_TYPES: readonly EntityType[] = ["component", "ui-component", "decision"];
/** Relations drawn on the architecture canvas. */
export const ARCH_RELATIONS: readonly RelationType[] = ["depends_on", "designed_in", "decided_by"];

export const ARCH_W = 208;
export const ARCH_H = 84;
const GAP_X = 28;
const GAP_Y = 30;

export interface ArchGraph {
  /** Components, UI components and decisions, plus the features that point at them. */
  entities: Entity[];
  relations: Relation[];
}

/** The part of the model the architecture view draws. */
export function architectureGraph(ix: ModelIndex): ArchGraph {
  const core = ix.model.entities.filter((e) => ARCH_TYPES.includes(e.type));
  const coreIds = new Set(core.map((e) => e.id));
  const relations = ix.model.relations.filter(
    (r) =>
      ARCH_RELATIONS.includes(r.type) &&
      coreIds.has(r.target) &&
      (coreIds.has(r.source) || ix.byId.get(r.source)?.type === "feature"),
  );
  // Features appear only as the starting point of an arrow into the architecture.
  const featureIds = new Set(relations.map((r) => r.source).filter((id) => !coreIds.has(id)));
  const features = ix.model.entities.filter((e) => featureIds.has(e.id));
  return { entities: [...features, ...core], relations };
}

export type ArchFlowNode = Node<{ entity: Entity } & Record<string, unknown>, "entity">;
export type ArchLabelNode = Node<{ text: string }, "label">;
export type ArchNode = ArchFlowNode | ArchLabelNode;
export type ArchEdge = Edge<{ relation: Relation; step?: number }, "arch">;

export const UNCONNECTED_LABEL = "Not connected to anything else";

/** Connected entities flow left to right; unconnected ones sit in a grid below. */
export function layoutArchitecture(
  graph: ArchGraph,
  hidden: ReadonlySet<string> = new Set(),
  /** The group a card is hidden with: its type, unless told otherwise. */
  keyOf: (e: Entity) => string = (e) => e.type,
): { nodes: ArchNode[]; edges: ArchEdge[] } {
  const visible = new Map(
    graph.entities.filter((e) => !hidden.has(keyOf(e))).map((e) => [e.id, e]),
  );
  const relations = graph.relations.filter((r) => visible.has(r.source) && visible.has(r.target));
  const connected = new Set(relations.flatMap((r) => [r.source, r.target]));

  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: GAP_Y, ranksep: 84, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  // Insert in model order so the layout is stable between scans.
  for (const e of visible.values())
    if (connected.has(e.id)) g.setNode(e.id, { width: ARCH_W, height: ARCH_H });
  for (const r of relations) g.setEdge(r.source, r.target);
  dagre.layout(g);

  const nodes: ArchNode[] = [];
  let maxY = 0;
  let minX = Infinity;
  for (const e of visible.values()) {
    if (!connected.has(e.id)) continue;
    const pos = g.node(e.id);
    const x = pos.x - ARCH_W / 2;
    const y = pos.y - ARCH_H / 2;
    maxY = Math.max(maxY, y + ARCH_H);
    minX = Math.min(minX, x);
    nodes.push(entityNode(e, x, y));
  }
  if (!Number.isFinite(minX)) minX = 0;

  const loose = [...visible.values()].filter((e) => !connected.has(e.id));
  if (loose.length) {
    const top = connected.size ? maxY + 84 : 0;
    nodes.push({
      id: "label:unconnected",
      type: "label",
      position: { x: minX, y: top },
      data: { text: UNCONNECTED_LABEL },
      selectable: false,
      draggable: false,
      focusable: false,
    });
    const cols = Math.max(3, Math.ceil(Math.sqrt(loose.length * 1.6)));
    loose.forEach((e, i) => {
      const x = minX + (i % cols) * (ARCH_W + GAP_X);
      const y = top + 36 + Math.floor(i / cols) * (ARCH_H + GAP_Y);
      nodes.push(entityNode(e, x, y));
    });
  }

  return {
    nodes,
    edges: relations.map((r) => ({
      id: r.id,
      source: r.source,
      target: r.target,
      type: "arch",
      data: { relation: r },
    })),
  };
}

function entityNode(entity: Entity, x: number, y: number): ArchFlowNode {
  return {
    id: entity.id,
    type: "entity",
    position: { x, y },
    data: { entity },
    width: ARCH_W,
    height: ARCH_H,
    draggable: false,
  };
}

/** The top of the window, against the map's left edge, that has the most cards in it. */
export function busiestTop(
  cards: { x: number; y: number }[],
  window: { x: number; width: number; height: number },
): number {
  const near = cards.filter((c) => c.x + ARCH_W <= window.x + window.width);
  let best = { top: 0, count: 0 };
  for (const { y: top } of [...near].sort((a, b) => a.y - b.y)) {
    const count = near.filter((c) => c.y >= top && c.y + ARCH_H <= top + window.height).length;
    if (count > best.count) best = { top, count };
  }
  return best.top;
}
