import path from "node:path";
import type { DocKind } from "../classify/classify.js";
import type { ParsedDoc, SourceAnchor } from "../parse/types.js";

/** What a repo path resolves to on disk. */
export type PathStatus = "file" | "dir" | "missing";

export interface DocNode {
  id: string;
  type: "doc";
  path: string;
  folder: string;
  title: string;
  kind: DocKind;
  lineCount: number;
  tasks: { total: number; done: number };
  externalLinks: number;
  inDegree: number;
  outDegree: number;
}

/** A link target that exists but is not a doc (source file, image, folder). */
export interface FileNode {
  id: string;
  type: "file";
  path: string;
  folder: string;
  isDir: boolean;
}

/** A link target that does not exist. */
export interface MissingNode {
  id: string;
  type: "missing";
  /** Resolved repo path, or null when the link points outside the root. */
  path: string | null;
  url: string;
}

export type GraphNode = DocNode | FileNode | MissingNode;

export interface EdgeLink {
  text: string;
  url: string;
  fragment: string | null;
  sectionId: string | null;
  anchor: SourceAnchor;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  /** Every link from source to target, in document order. */
  links: EdgeLink[];
}

export interface DocGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Doc ids with no links to or from other docs. */
  orphans: string[];
}

export interface GraphInputDoc extends ParsedDoc {
  classification: { kind: DocKind };
}

const INDEX_FILES = ["README.md", "readme.md", "index.md", "README.mdx", "index.mdx"];

/**
 * Build the doc map: docs as nodes, explicit links between them as edges.
 * Pure: path existence is passed in, so it is easy to test and to rebuild in the browser.
 */
export function buildDocGraph(
  docs: GraphInputDoc[],
  statusOf: (repoPath: string) => PathStatus,
): DocGraph {
  const docIds = new Set(docs.map((d) => d.path));
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();

  for (const doc of docs) {
    nodes.set(doc.path, {
      id: doc.path,
      type: "doc",
      path: doc.path,
      folder: path.posix.dirname(doc.path),
      title: doc.title,
      kind: doc.classification.kind,
      lineCount: doc.lineCount,
      tasks: { total: doc.tasks.length, done: doc.tasks.filter((t) => t.checked).length },
      externalLinks: doc.links.filter((l) => l.kind === "external").length,
      inDegree: 0,
      outDegree: 0,
    });
  }

  const resolveTarget = (targetPath: string | null, url: string): string => {
    if (targetPath === null) {
      const id = `missing:${url}`;
      if (!nodes.has(id)) nodes.set(id, { id, type: "missing", path: null, url });
      return id;
    }
    if (docIds.has(targetPath)) return targetPath;

    const status = statusOf(targetPath);
    if (status === "dir") {
      const prefix = targetPath === "." ? "" : `${targetPath}/`;
      const index = INDEX_FILES.map((f) => prefix + f).find((p) => docIds.has(p));
      if (index) return index;
    }
    if (status === "missing") {
      const id = `missing:${targetPath}`;
      if (!nodes.has(id)) nodes.set(id, { id, type: "missing", path: targetPath, url });
      return id;
    }
    const id = `file:${targetPath}`;
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        type: "file",
        path: targetPath,
        folder: path.posix.dirname(targetPath),
        isDir: status === "dir",
      });
    }
    return id;
  };

  for (const doc of docs) {
    for (const link of doc.links) {
      if (link.kind !== "internal") continue;
      const target = resolveTarget(link.targetPath, link.url);
      if (target === doc.path) continue; // self-links are navigation, not relationships
      const id = `${doc.path}->${target}`;
      let edge = edges.get(id);
      if (!edge) {
        edge = { id, source: doc.path, target, links: [] };
        edges.set(id, edge);
      }
      edge.links.push({
        text: link.text,
        url: link.url,
        fragment: link.fragment,
        sectionId: link.sectionId,
        anchor: link.anchor,
      });
    }
  }

  const connected = new Set<string>();
  for (const edge of edges.values()) {
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (source?.type === "doc") source.outDegree++;
    if (target?.type === "doc") {
      target.inDegree++;
      connected.add(edge.source);
      connected.add(edge.target);
    }
  }

  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    orphans: docs.map((d) => d.path).filter((p) => !connected.has(p)),
  };
}

const KIND_SHAPES: Partial<Record<DocKind, [string, string]>> = {
  readme: ["([", "])"],
  "agent-instructions": ["{{", "}}"],
  adr: ["[/", "/]"],
};

/** Render the doc graph as a Mermaid flowchart (docs and doc-to-doc links only). */
export function docGraphToMermaid(graph: DocGraph): string {
  const docs = graph.nodes.filter((n): n is DocNode => n.type === "doc");
  const ids = new Map(docs.map((d, i) => [d.id, `d${i}`]));
  const esc = (s: string) => s.replace(/"/g, "#quot;");
  const lines = ["flowchart LR"];

  const byFolder = new Map<string, DocNode[]>();
  for (const d of docs) byFolder.set(d.folder, [...(byFolder.get(d.folder) ?? []), d]);
  let sub = 0;
  for (const [folder, inFolder] of byFolder) {
    const nodeLines = inFolder.map((d) => {
      const [open, close] = KIND_SHAPES[d.kind] ?? ["[", "]"];
      return `${ids.get(d.id)}${open}"${esc(d.title)}<br/><small>${esc(d.path)}</small>"${close}`;
    });
    if (folder === ".") lines.push(...nodeLines.map((l) => `  ${l}`));
    else {
      lines.push(`  subgraph f${sub++}["${esc(folder)}/"]`);
      lines.push(...nodeLines.map((l) => `    ${l}`));
      lines.push("  end");
    }
  }
  for (const e of graph.edges) {
    const from = ids.get(e.source);
    const to = ids.get(e.target);
    if (from && to) lines.push(`  ${from} --> ${to}`);
  }
  return lines.join("\n") + "\n";
}
