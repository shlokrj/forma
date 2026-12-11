import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ingestLocal, isDocPath } from "./local.js";

let root: string;

async function put(rel: string, content = `# ${rel}\n`) {
  const abs = path.join(root, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content);
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "forma-ingest-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("isDocPath", () => {
  it.each([
    ["README.md", true],
    ["docs/guide.MDX", true],
    ["notes.markdown", true],
    [".cursorrules", true],
    [".cursor/rules/style.mdc", true],
    ["other/style.mdc", false],
    ["src/index.ts", false],
  ])("%s -> %s", (p, expected) => {
    expect(isDocPath(p)).toBe(expected);
  });
});

describe("ingestLocal", () => {
  it("collects markdown files sorted by path with posix relative paths", async () => {
    await put("README.md");
    await put("docs/spec.md");
    await put("docs/api/auth.md");
    await put("src/index.ts", "export {}");

    const result = await ingestLocal(root);
    expect(result.source).toEqual({ type: "local", root: path.resolve(root) });
    expect(result.docs.map((d) => d.path)).toEqual([
      "docs/api/auth.md",
      "docs/spec.md",
      "README.md",
    ]);
    expect(result.docs[2]?.content).toBe("# README.md\n");
  });

  it("includes agent instruction files in hidden folders", async () => {
    await put("AGENTS.md");
    await put(".github/copilot-instructions.md");
    await put(".cursor/rules/style.mdc");
    await put(".cursorrules", "be nice");

    const paths = (await ingestLocal(root)).docs.map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        "AGENTS.md",
        ".github/copilot-instructions.md",
        ".cursor/rules/style.mdc",
        ".cursorrules",
      ]),
    );
  });

  it("skips default ignored directories", async () => {
    await put("README.md");
    await put("node_modules/pkg/README.md");
    await put("dist/README.md");
    await put(".git/info.md");

    expect((await ingestLocal(root)).docs.map((d) => d.path)).toEqual(["README.md"]);
  });

  it("lists test fixtures as present without reading them as the project's", async () => {
    await put("README.md");
    await put("backend/fixtures/chat.json", "{}");
    await put("backend/fixtures/sample/README.md");
    await put("node_modules/x/fixtures/a.json", "{}");

    const r = await ingestLocal(root);
    expect(r.docs.map((d) => d.path)).toEqual(["README.md"]);
    expect(r.files).not.toContain("backend/fixtures/chat.json");
    expect(r.present).toEqual(["backend/fixtures/chat.json", "backend/fixtures/sample/README.md"]);
  });

  it("respects root and nested .gitignore files", async () => {
    await put(".gitignore", "drafts/\nsecret.md\n");
    await put("README.md");
    await put("drafts/idea.md");
    await put("secret.md");
    await put("docs/.gitignore", "*.tmp.md\n");
    await put("docs/keep.md");
    await put("docs/scratch.tmp.md");
    await put("scratch.tmp.md");

    const paths = (await ingestLocal(root)).docs.map((d) => d.path);
    expect(paths).toEqual(["docs/keep.md", "README.md", "scratch.tmp.md"]);
  });

  it("can ignore .gitignore and apply extra excludes", async () => {
    await put(".gitignore", "drafts/\n");
    await put("drafts/idea.md");
    await put("CHANGELOG.md");

    const paths = (
      await ingestLocal(root, { respectGitignore: false, exclude: ["CHANGELOG.md"] })
    ).docs.map((d) => d.path);
    expect(paths).toEqual(["drafts/idea.md"]);
  });

  it("skips files over the size limit and reports them", async () => {
    await put("big.md", "x".repeat(100));
    await put("small.md", "x");

    const result = await ingestLocal(root, { maxFileBytes: 10 });
    expect(result.docs.map((d) => d.path)).toEqual(["small.md"]);
    expect(result.skipped).toEqual([{ path: "big.md", reason: "larger than 10 bytes" }]);
  });

  it("does not follow symlinks", async () => {
    await put("real/doc.md");
    await symlink(path.join(root, "real"), path.join(root, "link"));

    expect((await ingestLocal(root)).docs.map((d) => d.path)).toEqual(["real/doc.md"]);
  });

  it("throws for missing paths and files", async () => {
    await put("README.md");
    await expect(ingestLocal(path.join(root, "nope"))).rejects.toThrow("does not exist");
    await expect(ingestLocal(path.join(root, "README.md"))).rejects.toThrow("Not a directory");
  });
});
