import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../parse/markdown.js";
import {
  buildDocGraph,
  docGraphToMermaid,
  type GraphInputDoc,
  type PathStatus,
} from "./docgraph.js";

const doc = (
  path: string,
  content: string,
  kind: GraphInputDoc["classification"]["kind"] = "other",
) => ({
  ...parseMarkdown(path, content),
  classification: { kind },
});

const disk: Record<string, PathStatus> = {
  src: "dir",
  "src/auth.ts": "file",
  docs: "dir",
};
const statusOf = (p: string) => disk[p] ?? "missing";

const docs = [
  doc(
    "README.md",
    "# App\n\n[Spec](docs/spec.md), [spec again](docs/spec.md#auth), [docs](docs/), [code](src/auth.ts), [gone](nope.md), [web](https://x.y), [self](README.md#app), [up](../../out.md)\n",
    "readme",
  ),
  doc("docs/README.md", "# Docs index\n\n- [ ] a\n- [x] b\n"),
  doc("docs/spec.md", "# Spec\n\n## Auth\n\nSee [the readme](../README.md).\n", "spec"),
  doc("docs/orphan.md", "# Alone\n"),
];

describe("buildDocGraph", () => {
  const graph = buildDocGraph(docs, statusOf);
  const node = (id: string) => graph.nodes.find((n) => n.id === id);

  it("creates doc nodes with stats", () => {
    expect(node("README.md")).toMatchObject({
      type: "doc",
      kind: "readme",
      folder: ".",
      externalLinks: 1,
      outDegree: 5,
      inDegree: 1,
    });
    expect(node("docs/README.md")).toMatchObject({ tasks: { total: 2, done: 1 }, inDegree: 1 });
  });

  it("merges repeated links into one edge and keeps each link's source", () => {
    const edge = graph.edges.find((e) => e.id === "README.md->docs/spec.md")!;
    expect(edge.links.map((l) => [l.text, l.fragment, l.anchor.startLine])).toEqual([
      ["Spec", null, 3],
      ["spec again", "auth", 3],
    ]);
  });

  it("resolves folder links to their index doc", () => {
    expect(graph.edges.some((e) => e.id === "README.md->docs/README.md")).toBe(true);
  });

  it("adds file and missing nodes for non-doc targets", () => {
    expect(node("file:src/auth.ts")).toMatchObject({ type: "file", isDir: false, folder: "src" });
    expect(node("missing:nope.md")).toMatchObject({ type: "missing", path: "nope.md" });
    expect(node("missing:../../out.md")).toMatchObject({ type: "missing", path: null });
  });

  it("skips self links, anchors and external links", () => {
    expect(graph.edges.map((e) => e.id).sort()).toEqual([
      "README.md->docs/README.md",
      "README.md->docs/spec.md",
      "README.md->file:src/auth.ts",
      "README.md->missing:../../out.md",
      "README.md->missing:nope.md",
      "docs/spec.md->README.md",
    ]);
  });

  it("lists docs with no doc-to-doc links as orphans", () => {
    expect(graph.orphans).toEqual(["docs/orphan.md"]);
  });

  it("treats a doc linked only to a file as an orphan", () => {
    const g = buildDocGraph([doc("a.md", "[code](src/auth.ts)")], statusOf);
    expect(g.orphans).toEqual(["a.md"]);
  });
});

describe("docGraphToMermaid", () => {
  it("renders docs grouped by folder and doc-to-doc edges only", () => {
    const out = docGraphToMermaid(buildDocGraph(docs, statusOf));
    expect(out).toBe(
      [
        "flowchart LR",
        '  d0(["App<br/><small>README.md</small>"])',
        '  subgraph f0["docs/"]',
        '    d1["Docs index<br/><small>docs/README.md</small>"]',
        '    d2["Spec<br/><small>docs/spec.md</small>"]',
        '    d3["Alone<br/><small>docs/orphan.md</small>"]',
        "  end",
        "  d0 --> d2",
        "  d0 --> d1",
        "  d2 --> d0",
        "",
      ].join("\n"),
    );
  });

  it("escapes quotes in titles", () => {
    const out = docGraphToMermaid(buildDocGraph([doc("a.md", '# Say "hi"\n')], statusOf));
    expect(out).toContain("Say #quot;hi#quot;");
  });
});
