import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatScan } from "../src/format.js";
import { scan } from "../src/scan.js";

const fixture = (name: string) =>
  path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", name);

async function scanFixture(name: string) {
  const result = await scan(fixture(name));
  const text = formatScan(result).replaceAll(result.root, `<fixtures>/${name}`);
  return { result, text };
}

describe("fixture: small", () => {
  it("matches snapshot", async () => {
    const { result, text } = await scanFixture("small");
    expect(result.docs.map((d) => d.path)).toEqual(["docs/spec.md", "README.md"]);
    expect(result.brokenLinks).toEqual([]);
    expect(text).toMatchSnapshot();
  });
});

describe("fixture: medium", () => {
  it("finds every doc including agent files", async () => {
    const { result } = await scanFixture("medium");
    expect(result.docs.map((d) => d.path)).toEqual([
      ".cursor/rules/style.mdc",
      "AGENTS.md",
      "CLAUDE.md",
      "docs/adr/001-use-postgres.md",
      "docs/architecture.md",
      "docs/design-system.md",
      "docs/progress.md",
      "docs/roadmap.md",
      "docs/spec.md",
      "README.md",
    ]);
    expect(result.brokenLinks).toEqual([]);
  });

  it("extracts the auth requirements and session expiry rule from the spec", async () => {
    const { result } = await scanFixture("medium");
    const spec = result.docs.find((d) => d.path === "docs/spec.md")!;
    expect(spec.title).toBe("Taskflow product spec");
    expect(spec.frontmatter).toMatchObject({ status: "approved" });
    const auth = spec.tasks.filter((t) => t.anchor.startLine < 24);
    expect(auth.map((t) => [t.text, t.checked])).toEqual([
      ["Users can sign in with email and password", true],
      ["Passwords are hashed with argon2", true],
      ["Sessions are stored server-side", true],
      ["Users can reset a forgotten password", false],
      ["Rate-limit failed sign-in attempts", false],
    ]);
    expect(spec.tables[0]?.rows[0]).toEqual(["Session expiry", "24 hours"]);
  });

  it("captures cross-doc links with fragments", async () => {
    const { result } = await scanFixture("medium");
    const spec = result.docs.find((d) => d.path === "docs/spec.md")!;
    expect(spec.links.map((l) => [l.targetPath, l.fragment])).toEqual([
      ["docs/design-system.md", "login-form"],
      ["docs/architecture.md", "job-queue"],
    ]);
  });

  it("matches snapshot", async () => {
    expect((await scanFixture("medium")).text).toMatchSnapshot();
  });

  it("flags the docs that disagree on session expiry", async () => {
    const { result } = await scanFixture("medium");
    const conflicts = result.verification.findings.filter((f) => f.kind === "value-vs-docs");
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      status: "contradicted",
      claim: { anchor: { path: "docs/architecture.md", startLine: 21 } },
      evidence: [{ kind: "doc", anchor: { path: "docs/spec.md", startLine: 23 } }],
    });
  });

  it("checks stated values and file mentions against the code", async () => {
    const { result } = await scanFixture("medium");
    const found = result.verification.findings
      .filter((f) => f.kind === "value-vs-code" || f.kind === "path")
      .map((f) => [f.status, `${f.claim.anchor.path}:${f.claim.anchor.startLine}`]);
    expect(found).toEqual([
      ["verified", "docs/architecture.md:21"],
      ["contradicted", "docs/spec.md:23"],
      ["verified", "docs/spec.md:24"],
      ["stale", "docs/architecture.md:22"],
    ]);
  });

  it("indexes the source code next to the docs", async () => {
    const { result } = await scanFixture("medium");
    const { code } = result;
    expect(code.files.map((f) => f.path)).toEqual([
      ".env.example",
      "src/auth/session.ts",
      "src/db.ts",
      "src/server.ts",
      "src/tasks/tasks.ts",
    ]);
    expect(code.paths).toContain("docs/spec.md");
    expect(code.routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/sessions",
      "DELETE /api/sessions/:id",
      "POST /api/tasks",
      "PUT /api/tasks/:id/assignee",
      "DELETE /api/tasks/:id",
    ]);
    expect(code.config.find((c) => c.name === "SESSION_TTL_SECONDS")).toMatchObject({
      number: 604800,
      unit: "s",
      anchor: { path: "src/auth/session.ts", startLine: 5 },
    });
    expect(code.symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining(["createSession", "revokeSession", "createTask", "Task"]),
    );
  });
});

describe("fixture: messy", () => {
  it("handles odd files without crashing", async () => {
    const { result } = await scanFixture("messy");
    const byPath = Object.fromEntries(result.docs.map((d) => [d.path, d]));

    expect(Object.keys(byPath)).not.toContain("drafts/secret.md");
    expect(Object.keys(byPath)).not.toContain("script.py");
    expect(Object.keys(byPath)).toContain(".cursorrules");

    expect(byPath["README.markdown"]?.title).toBe("Project Title");
    expect(byPath["empty.md"]).toMatchObject({ title: "empty.md", lineCount: 0 });
    expect(byPath["no-headings.md"]?.title).toBe("no-headings.md");
    expect(byPath["bad-frontmatter.md"]?.frontmatterError).toBeTruthy();
    expect(byPath["bad-frontmatter.md"]?.title).toBe("Still parses");
    expect(byPath["component.mdx"]?.tasks).toHaveLength(1);

    const windows = byPath["windows.md"]!;
    expect(windows.lineCount).toBe(7);
    expect(windows.tasks[0]).toMatchObject({ text: "crlf task", checked: true });

    const ids: string[] = [];
    const walk = (s: (typeof byPath)[string]["sections"]) =>
      s.forEach((x) => (ids.push(x.id), walk(x.children)));
    walk(byPath["dupes.md"]!.sections);
    expect(ids).toEqual([
      "notes",
      "notes-1",
      "notes-2",
      "ünïcödé--émoji-",
      "level-4",
      "level-5",
      "level-6",
    ]);
  });

  it("reports broken and out-of-root links but resolves reference links", async () => {
    const { result } = await scanFixture("messy");
    expect(result.brokenLinks.map((b) => [b.from, b.link.url])).toEqual([
      ["README.markdown", "docs/nope.md"],
      ["README.markdown", "../../etc/passwd"],
    ]);
  });

  it("matches snapshot", async () => {
    expect((await scanFixture("messy")).text).toMatchSnapshot();
  });
});

describe("doc graph on fixtures", () => {
  it("connects the medium repo's docs", async () => {
    const { result } = await scanFixture("medium");
    const docEdges = result.graph.edges.map((e) => `${e.source} -> ${e.target}`).sort();
    expect(docEdges).toContain("docs/spec.md -> docs/design-system.md");
    expect(docEdges).toContain("docs/spec.md -> docs/architecture.md");
    expect(docEdges).toContain("docs/architecture.md -> docs/adr/001-use-postgres.md");
    expect(docEdges).toHaveLength(13);
    expect(result.graph.orphans).toEqual([".cursor/rules/style.mdc"]);
  });

  it("puts broken links in the messy repo on missing nodes", async () => {
    const { result } = await scanFixture("messy");
    const missing = result.graph.nodes.filter((n) => n.type === "missing").map((n) => n.id);
    expect(missing.sort()).toEqual(["missing:../../etc/passwd", "missing:docs/nope.md"]);
    expect(
      result.graph.edges.some(
        (e) => e.source === "notes/deep/deeper/spec.md" && e.target === "README.markdown",
      ),
    ).toBe(true);
  });
});
