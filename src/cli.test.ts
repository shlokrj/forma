import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { main } from "./cli.js";

let root: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "forma-cli-"));
  await mkdir(path.join(root, "docs"));
  await writeFile(
    path.join(root, "README.md"),
    "# Demo\n\nSee [spec](docs/spec.md) and [missing](docs/gone.md).\n\n## Todo\n\n- [x] a\n- [ ] b\n",
  );
  await writeFile(path.join(root, "docs/spec.md"), "---\ntitle: Spec\n---\n# S\n\n### Deep\n");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

async function capture(argv: string[]) {
  let stdout = "";
  let stderr = "";
  const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    const code = await main(argv);
    return { code, stdout, stderr };
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
}

describe("cli", () => {
  it("prints a human-readable dump with broken links", async () => {
    const { code, stdout } = await capture([root, "--no-color"]);
    expect(code).toBe(0);
    expect(stdout).toContain("2 docs, 14 lines");
    expect(stdout).toContain("README.md  [readme]  Demo");
    expect(stdout).toContain("tasks 1/2");
    expect(stdout).toContain("docs/spec.md  [spec]  Spec");
    expect(stdout).toContain("### Deep");
    expect(stdout).toContain("1 broken internal link");
    expect(stdout).toContain("README.md:3  → docs/gone.md");
    expect(stdout).toContain("1 connection between docs · 0 unlinked docs");
  });

  it("prints a mermaid doc map", async () => {
    const { code, stdout } = await capture([root, "--mermaid"]);
    expect(code).toBe(0);
    expect(stdout.startsWith("flowchart LR\n")).toBe(true);
    expect(stdout).toContain(" --> ");
    expect((await capture([root, "--mermaid", "--json"])).code).toBe(2);
  });

  it("respects --depth", async () => {
    const { stdout } = await capture([root, "--no-color", "--depth", "2"]);
    expect(stdout).not.toContain("### Deep");
  });

  it("prints json", async () => {
    const { code, stdout } = await capture([root, "--json"]);
    expect(code).toBe(0);
    const data = JSON.parse(stdout);
    expect(data.docs.map((d: { path: string }) => d.path)).toEqual(["docs/spec.md", "README.md"]);
    expect(data.brokenLinks).toHaveLength(1);
  });

  it("answers a question, citing where the answer comes from", async () => {
    const medium = path.resolve(__dirname, "../test/fixtures/medium");
    const { code, stdout } = await capture([
      "ask",
      medium,
      "What is affected if I change the database?",
      "--no-color",
    ]);
    expect(code).toBe(0);
    expect(stdout).toContain("read as: What changing Database affects");
    expect(stdout).toContain("Web app  Uses API server, which uses Database.");
    expect(stdout).toContain("docs/architecture.md:13");

    const json = JSON.parse((await capture(["ask", medium, "list decisions", "--json"])).stdout);
    expect(json.query).toEqual({ kind: "list", type: "decision" });

    const unread = await capture(["ask", medium, "hello", "--no-color"]);
    expect(unread.code).toBe(1);
    expect(unread.stdout).toContain("Questions these docs can answer:");
    expect((await capture(["ask", medium])).stdout).toContain("Ask a question in quotes.");
    expect((await capture(["ask"])).code).toBe(2);
  });

  it("prints a prompt for an idea, with nothing else on stdout", async () => {
    // A model that can't be reached, so the test never calls a real one.
    vi.stubEnv("FORMA_LLM_BASE_URL", "http://127.0.0.1:9");
    vi.stubEnv("FORMA_MODEL", "none");
    try {
      const { code, stdout, stderr } = await capture(["idea", "A phone app to split chores"]);
      expect(code).toBe(0);
      expect(stdout).toMatch(/^I'm starting a new project/);
      expect(stdout).toContain("> A phone app to split chores");
      expect(stdout).toContain("### `docs/spec.md`");
      expect(stderr).toContain("shaped by forma's own rules");
      expect((await capture(["idea", "chores"])).code).toBe(2);
      expect((await capture(["idea"])).code).toBe(2);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("handles help, version and bad input", async () => {
    expect((await capture(["--help"])).stdout).toContain("usage");
    expect((await capture(["-v"])).stdout).toBe("0.0.0\n");
    expect((await capture([])).code).toBe(2);
    expect((await capture([root, "--depth", "0"])).code).toBe(2);
    expect((await capture([root, "--bogus"])).code).toBe(2);
    const missing = await capture([path.join(root, "nope")]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("does not exist");
  });
});

describe("forma start", () => {
  it("starts an idea from its link, here, and not over another", async () => {
    const { makeHandoff } = await import("./idea/handoff.js");
    const { encodeIdea, ideaLink } = await import("./idea/link.js");
    const { shapeByRules } = await import("./idea/rules.js");
    const text = "A phone app for roommates to split chores and swap turns";
    const link = ideaLink(
      "https://forma.example",
      await encodeIdea(makeHandoff({ text, form: shapeByRules(text) })),
    );
    const here = await mkdtemp(path.join(tmpdir(), "forma-start-"));
    const was = process.cwd();
    process.chdir(here);
    try {
      const first = await capture(["start", link]);
      expect(first.code).toBe(0);
      expect(first.stdout).toMatch(/\.forma\/idea\.json/);
      const { readFile } = await import("node:fs/promises");
      expect(JSON.parse(await readFile(".forma/idea.json", "utf8")).text).toBe(text);
      expect((await capture(["start", link])).code).toBe(1);
      expect(
        (await capture(["start", "https://forma.example/#/idea/shared?d=junk"])).stderr,
      ).toMatch(/doesn't carry an idea/);
    } finally {
      process.chdir(was);
      await rm(here, { recursive: true, force: true });
    }
  });
});
