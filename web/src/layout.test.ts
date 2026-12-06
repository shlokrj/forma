import { describe, expect, it } from "vitest";
import type { DocGraph, DocNode } from "./api";
import { DOC_H, DOC_W, layoutGraph, UNLINKED_LABEL } from "./layout";

const doc = (id: string, kind: DocNode["kind"] = "other"): DocNode => ({
  id,
  type: "doc",
  path: id,
  folder: ".",
  title: id,
  kind,
  lineCount: 1,
  tasks: { total: 0, done: 0 },
  externalLinks: 0,
  inDegree: 0,
  outDegree: 0,
});

const edge = (source: string, target: string) => ({
  id: `${source}->${target}`,
  source,
  target,
  links: [],
});

const graph: DocGraph = {
  nodes: [
    doc("a.md", "readme"),
    doc("b.md", "spec"),
    doc("c.md", "adr"),
    doc("lonely.md"),
    { id: "file:src/x.ts", type: "file", path: "src/x.ts", folder: "src", isDir: false },
    { id: "missing:gone.md", type: "missing", path: "gone.md", url: "gone.md" },
  ],
  edges: [
    edge("a.md", "b.md"),
    edge("b.md", "c.md"),
    edge("a.md", "file:src/x.ts"),
    edge("a.md", "missing:gone.md"),
  ],
  orphans: ["lonely.md"],
};

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));

describe("layoutGraph", () => {
  it("lays connected docs out left to right", () => {
    const { nodes } = layoutGraph(graph);
    const n = byId(nodes);
    expect(n.get("a.md")!.position.x).toBeLessThan(n.get("b.md")!.position.x);
    expect(n.get("b.md")!.position.x).toBeLessThan(n.get("c.md")!.position.x);
    expect(n.get("a.md")).toMatchObject({ type: "doc", width: DOC_W, height: DOC_H });
  });

  it("puts unlinked docs under a label below the map", () => {
    const { nodes } = layoutGraph(graph);
    const n = byId(nodes);
    const label = n.get("label:unlinked")!;
    expect(label.data).toEqual({ text: UNLINKED_LABEL });
    const connectedBottom = Math.max(
      ...["a.md", "b.md", "c.md"].map((id) => n.get(id)!.position.y + DOC_H),
    );
    expect(label.position.y).toBeGreaterThan(connectedBottom);
    expect(n.get("lonely.md")!.position.y).toBeGreaterThan(label.position.y);
  });

  it("hides file nodes unless asked, but always shows missing targets", () => {
    const hidden = byId(layoutGraph(graph).nodes);
    expect(hidden.has("file:src/x.ts")).toBe(false);
    expect(hidden.get("missing:gone.md")?.type).toBe("file");

    const shown = layoutGraph(graph, { showFiles: true });
    expect(byId(shown.nodes).has("file:src/x.ts")).toBe(true);
    expect(shown.edges.map((e) => e.id)).toContain("a.md->file:src/x.ts");
  });

  it("filters out hidden kinds and their edges; newly isolated docs move to the unlinked grid", () => {
    const { nodes, edges } = layoutGraph(graph, { hiddenKinds: new Set(["spec"]) });
    const n = byId(nodes);
    expect(n.has("b.md")).toBe(false);
    expect(edges.some((e) => e.source === "b.md" || e.target === "b.md")).toBe(false);
    expect(n.get("c.md")!.position.y).toBeGreaterThan(n.get("label:unlinked")!.position.y);
  });

  it("handles a graph with no links at all", () => {
    const { nodes, edges } = layoutGraph({
      nodes: [doc("x.md"), doc("y.md")],
      edges: [],
      orphans: ["x.md", "y.md"],
    });
    expect(edges).toEqual([]);
    expect(nodes.map((x) => x.id)).toEqual(["label:unlinked", "x.md", "y.md"]);
  });

  it("does not overlap nodes", () => {
    const { nodes } = layoutGraph(graph, { showFiles: true });
    const boxes = nodes
      .filter((x) => x.type !== "label")
      .map((x) => ({ id: x.id, ...x.position, w: x.width!, h: x.height! }));
    for (const p of boxes)
      for (const q of boxes) {
        if (p.id >= q.id) continue;
        const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
        expect(overlap, `${p.id} overlaps ${q.id}`).toBe(false);
      }
  });
});
