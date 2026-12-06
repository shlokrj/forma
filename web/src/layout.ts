import dagre from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { DocGraph, DocKind, DocNode, EdgeLink, FileNode, MissingNode } from "./api";

export const DOC_W = 248;
export const DOC_H = 112;
export const FILE_W = 210;
export const FILE_H = 38;
const GAP_X = 32;
const GAP_Y = 36;

export type DocFlowNode = Node<DocNode & Record<string, unknown>, "doc">;
export type FileFlowNode = Node<(FileNode | MissingNode) & Record<string, unknown>, "file">;
export type LabelFlowNode = Node<{ text: string }, "label">;
export type FlowNode = DocFlowNode | FileFlowNode | LabelFlowNode;
export type FlowEdge = Edge<{ links: EdgeLink[] }, "doc">;

export interface LayoutOptions {
  hiddenKinds?: ReadonlySet<DocKind>;
  /** Show non-doc files that docs link to. Missing targets are always shown. */
  showFiles?: boolean;
}

export const UNLINKED_LABEL = "Not linked to or from other docs";

/**
 * Place the doc graph on the canvas: connected docs flow left to right (dagre),
 * unlinked docs sit in a grid underneath so they never clutter the main map.
 */
export function layoutGraph(
  graph: DocGraph,
  options: LayoutOptions = {},
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const hidden = options.hiddenKinds ?? new Set<DocKind>();
  const visible = new Map(
    graph.nodes
      .filter((n) => (n.type === "doc" ? !hidden.has(n.kind) : true))
      .filter((n) => n.type !== "file" || options.showFiles)
      .map((n) => [n.id, n]),
  );

  const edges = graph.edges.filter((e) => visible.has(e.source) && visible.has(e.target));
  const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
  const size = (id: string) =>
    visible.get(id)?.type === "doc"
      ? { width: DOC_W, height: DOC_H }
      : { width: FILE_W, height: FILE_H };

  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: GAP_Y, ranksep: 96, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const id of connected) g.setNode(id, size(id));
  for (const e of edges) g.setEdge(e.source, e.target);
  dagre.layout(g);

  const nodes: FlowNode[] = [];
  let maxY = 0;
  let minX = Infinity;
  for (const id of connected) {
    const pos = g.node(id);
    const { width, height } = size(id);
    const x = pos.x - width / 2;
    const y = pos.y - height / 2;
    maxY = Math.max(maxY, y + height);
    minX = Math.min(minX, x);
    nodes.push(toFlowNode(visible.get(id)!, x, y));
  }
  if (!Number.isFinite(minX)) minX = 0;

  // Unlinked docs: a grid below the connected map.
  const loose = [...visible.values()].filter((n) => !connected.has(n.id) && n.type === "doc");
  if (loose.length) {
    const top = connected.size ? maxY + 96 : 0;
    nodes.push({
      id: "label:unlinked",
      type: "label",
      position: { x: minX, y: top },
      data: { text: UNLINKED_LABEL },
      selectable: false,
      draggable: false,
      focusable: false,
    });
    const cols = Math.max(3, Math.ceil(Math.sqrt(loose.length * 1.6)));
    loose.forEach((n, i) => {
      const x = minX + (i % cols) * (DOC_W + GAP_X);
      const y = top + 36 + Math.floor(i / cols) * (DOC_H + GAP_Y);
      nodes.push(toFlowNode(n, x, y));
    });
  }

  return {
    nodes,
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: "doc",
      data: { links: e.links },
    })),
  };
}

function toFlowNode(n: DocNode | FileNode | MissingNode, x: number, y: number): FlowNode {
  if (n.type === "doc") {
    return {
      id: n.id,
      type: "doc",
      position: { x, y },
      data: { ...n },
      width: DOC_W,
      height: DOC_H,
      draggable: false,
    };
  }
  return {
    id: n.id,
    type: "file",
    position: { x, y },
    data: { ...n },
    width: FILE_W,
    height: FILE_H,
    draggable: false,
  };
}
