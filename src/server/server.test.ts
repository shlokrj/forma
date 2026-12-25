import { ModelError } from "../agent/provider.js";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { shapeByRules } from "../idea/rules.js";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScanResult } from "../scan.js";
import {
  keptFor,
  serve,
  type AskResult,
  type ConnectPayload,
  type DocPayload,
  type FilePayload,
  type IdeaForm,
  type QuestionsPayload,
  type RunningServer,
  type ScanPayload,
  type ProgressPayload,
  type StartPayload,
} from "./server.js";

const medium = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../test/fixtures/medium",
);

describe("serve", () => {
  let web: string;
  let app: RunningServer;

  beforeAll(async () => {
    web = await mkdtemp(path.join(tmpdir(), "forma-web-"));
    await mkdir(path.join(web, "assets"));
    await writeFile(path.join(web, "index.html"), "<!doctype html><title>app</title>");
    await writeFile(path.join(web, "assets", "app.js"), "console.log(1)");
    await writeFile(path.join(tmpdir(), "forma-secret.txt"), "secret");
    app = await serve({ input: medium, webDir: web, port: 0 });
  });

  afterAll(async () => {
    await app.close();
    await rm(web, { recursive: true, force: true });
  });

  const get = (p: string, init?: RequestInit) => fetch(app.url + p, init);

  it("binds to loopback", () => {
    expect(app.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("serves the scan without doc contents", async () => {
    const res = await get("/api/scan");
    expect(res.status).toBe(200);
    const body = (await res.json()) as ScanPayload & { docs: { content?: string }[] };
    expect(body.docs).toHaveLength(10);
    expect(body.docs[0]?.content).toBeUndefined();
    expect(body.graph.edges.length).toBe(13);
    expect(new Date(body.scannedAt).getTime()).not.toBeNaN();
  });

  it("serves one doc with its content", async () => {
    const res = await get(`/api/doc?path=${encodeURIComponent("docs/spec.md")}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as DocPayload;
    expect(body.doc.classification.kind).toBe("spec");
    expect(body.content).toContain("# Taskflow spec");
  });

  it("serves source files the scan saw, and nothing else", async () => {
    const res = await get(`/api/file?path=${encodeURIComponent("src/auth/session.ts")}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as FilePayload;
    expect(body.content).toContain("SESSION_TTL_SECONDS");
    expect((await get("/api/file?path=../../etc/passwd")).status).toBe(404);
    expect((await get(`/api/file?path=${encodeURIComponent("/etc/passwd")}`)).status).toBe(404);
  });

  it("sends verification findings with the scan", async () => {
    const body = (await (await get("/api/scan")).json()) as ScanPayload;
    expect(body.verification.findings.some((f) => f.status === "contradicted")).toBe(true);
    expect("code" in body).toBe(false);
  });

  it("answers questions, and suggests some", async () => {
    const res = await get(`/api/ask?q=${encodeURIComponent("What's left in Authentication?")}`);
    expect(res.status).toBe(200);
    const answer = (await res.json()) as AskResult;
    expect(answer).toMatchObject({
      understood: "Work not built yet in Authentication",
      query: { kind: "gaps", scope: "feature:authentication" },
    });
    expect((await get("/api/ask?q=")).status).toBe(400);
    expect((await get(`/api/ask?q=${"x".repeat(501)}`)).status).toBe(413);
    const { questions } = (await (await get("/api/questions")).json()) as QuestionsPayload;
    expect(questions).toContain("Which requirements aren't implemented?");
  });

  it("serves the project's history, read from its own git", async () => {
    const { history } = (await (await get("/api/history")).json()) as {
      history: { commits: { sha: string }[]; people: unknown[]; files: Record<string, unknown> };
    };
    // The fixture lives in Forma's own repo: its history is Forma's, as seen from the fixture.
    expect(history.commits.length).toBeGreaterThan(0);
    expect(history.people.length).toBeGreaterThan(0);
    expect(Object.keys(history.files).every((f) => !f.startsWith("test/fixtures"))).toBe(true);
  });

  it("404s for unknown docs and endpoints", async () => {
    expect((await get("/api/doc?path=../../etc/passwd")).status).toBe(404);
    expect((await get("/api/nope")).status).toBe(404);
  });

  it("rescans on POST", async () => {
    const res = await get("/api/rescan", { method: "POST" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ScanPayload).docs).toHaveLength(10);
  });

  it("serves static files with cache headers and falls back to the app shell", async () => {
    const asset = await get("/assets/app.js");
    expect(asset.headers.get("content-type")).toMatch(/javascript/);
    expect(asset.headers.get("cache-control")).toMatch(/immutable/);

    const deep = await get("/doc/docs/spec.md");
    expect(await deep.text()).toContain("<title>app</title>");
  });

  it("does not serve files outside the web folder", async () => {
    const res = await get("/..%2f..%2fforma-secret.txt");
    expect([403, 200]).toContain(res.status);
    expect(await res.text()).not.toContain("secret");
  });

  it("rejects writes to static paths", async () => {
    expect((await get("/", { method: "POST" })).status).toBe(405);
  });
});

describe("serve without a built web app", () => {
  it("shows a hint page but keeps the api working", async () => {
    const app = await serve({ input: medium, webDir: null, port: 0 });
    try {
      expect(await (await fetch(app.url)).text()).toContain("has not been built");
      expect((await fetch(app.url + "/api/scan")).status).toBe(200);
    } finally {
      await app.close();
    }
  });
});

describe("serve errors", () => {
  it("fails for a missing input", async () => {
    await expect(serve({ input: "/definitely/not/here", webDir: null, port: 0 })).rejects.toThrow(
      "does not exist",
    );
  });
});

describe("opening a project from the app", () => {
  let app: RunningServer;
  const small = path.join(path.dirname(medium), "small");

  beforeAll(async () => {
    app = await serve({
      webDir: null,
      port: 0,
      watch: false,
      pickFolder: async () => small,
      agent: { env: {}, probeLocal: false },
    });
  });

  it("opens the system's folder dialog for the page, and only for it", async () => {
    const pick = (headers: Record<string, string> = {}) =>
      fetch(`${app.url}/api/pick-folder`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: "{}",
      });
    expect(await (await pick()).json()).toEqual({ path: small });
    expect((await pick({ origin: "https://evil.example" })).status).toBe(403);
  });

  it("starts an idea in a folder for an agent to pick up, but not over another (decision 045)", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "forma-start-"));
    const text = "A phone app for roommates to split chores and swap turns";
    const idea = { text, form: shapeByRules(text), answers: [], choices: {}, edits: undefined };
    const start = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${app.url}/api/idea/start`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    try {
      const res = await start({ folder, idea });
      expect(res.status).toBe(200);
      const out = (await res.json()) as StartPayload;
      expect(out.wrote.map((w) => w.file)).toEqual([
        ".forma/idea.json",
        ".mcp.json",
        ".vscode/mcp.json",
      ]);
      expect(JSON.parse(await readFile(path.join(folder, ".forma/idea.json"), "utf8")).text).toBe(
        text,
      );
      expect((await start({ folder, idea })).status).toBe(409);
      expect((await start({ folder: "relative/path", idea })).status).toBe(400);
      expect((await start({ folder, idea: { text: 1 } })).status).toBe(400);
      expect((await start({ folder, idea }, { origin: "https://evil.example" })).status).toBe(403);

      // The live loop: the page follows the folder as the agent writes in it.
      const progress = (body: unknown) =>
        fetch(`${app.url}/api/idea/progress`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const before = (await (await progress({ folder })).json()) as ProgressPayload;
      expect(before.check.done).toBe(0);
      expect(before.check.files.every((f) => f.state === "missing")).toBe(true);
      const first = before.check.files[0]!.path;
      await mkdir(path.dirname(path.join(folder, first)), { recursive: true });
      await writeFile(path.join(folder, first), "# Fairshare\n\nSplits chores.\n");
      const after = (await (await progress({ folder })).json()) as ProgressPayload;
      expect(after.check.files.find((f) => f.path === first)!.state).not.toBe("missing");
      const gone = await progress({ folder: path.join(folder, "nothing-here") });
      expect(gone.status).toBe(404);
      expect(((await gone.json()) as { code: string }).code).toBe("no-idea");
      expect((await progress({ folder: "relative" })).status).toBe(400);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("gives the lines that connect an agent to this Forma", async () => {
    const lines = (await (await fetch(`${app.url}/api/idea/connect`)).json()) as ConnectPayload;
    expect(lines.claude).toMatch(/^claude mcp add forma -- /);
    expect(lines.codex).toMatch(/^codex mcp add forma -- .* mcp$/);
    // One line each: VS Code's adds Forma to the profile, told the folder it is opened in.
    const vscode = lines.vscode.match(/^code --add-mcp '(.*)'$/)?.[1];
    expect(JSON.parse(vscode!)).toMatchObject({
      name: "forma",
      args: expect.arrayContaining(["mcp", "${workspaceFolder}"]),
    });
    expect(JSON.parse(lines.cursor).mcpServers.forma.args.at(-1)).toBe("mcp");
    expect(lines.cursor).not.toContain("\n");
  });

  afterAll(async () => {
    await app.close();
  });

  const open = (input: unknown, headers: Record<string, string> = {}) =>
    fetch(`${app.url}/api/open`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ input }),
    });

  it("shapes an idea with no project open", async () => {
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(app.url + "/api/idea", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    const res = await post({ text: "A phone app for roommates to split chores" });
    expect(res.status).toBe(200);
    const form = (await res.json()) as IdeaForm;
    expect(form.by).toBeNull();
    expect(form.files.some((f) => f.path === "docs/spec.md" && f.picked)).toBe(true);
    expect((await post({ text: "chores" })).status).toBe(400);
    expect((await post({ text: "a ".repeat(3000) })).status).toBe(413);
    expect((await post({ text: "a b c" }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("says why a question about an idea can't be answered", async () => {
    const post = (body: unknown) =>
      fetch(app.url + "/api/idea/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "A phone app for roommates", ...(body as object) }),
      });
    const res = await post({ question: "What am I missing?" });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toContain("No model is connected");
    expect((await post({})).status).toBe(400);
    expect((await post({ question: "a".repeat(501) })).status).toBe(413);
  });

  it("answers a question about an idea with the model", async () => {
    let asked = "";
    const app = await serve({
      webDir: null,
      port: 0,
      watch: false,
      agent: {
        env: { GROQ_API_KEY: "q" },
        probeLocal: false,
        list: async () => [{ id: "openai/gpt-oss-120b" }],
        chat: async (_config, messages) => {
          asked = String(messages.at(-1)?.content);
          return { content: JSON.stringify({ answer: "Start with swaps." }), toolCalls: [] };
        },
      },
    });
    try {
      const res = await fetch(app.url + "/api/idea/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Whatever else is sent, only what is expected is read.
        body: JSON.stringify({
          text: "A phone app for roommates",
          question: "Where do I start?",
          features: [{ name: "Swap" }, null, "x"],
          parts: 4,
          earlier: [{ question: 1 }],
        }),
      });
      expect(await res.json()).toMatchObject({ answer: "Start with swaps.", suggestions: [] });
      expect(asked).toContain("- Swap");
      expect(asked).toContain("Where do I start?");
    } finally {
      await app.close();
    }
  });

  it("opens nothing once whoever asked has stopped", async () => {
    const stop = new AbortController();
    const asked = fetch(`${app.url}/api/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: medium }),
      signal: stop.signal,
    });
    setTimeout(() => stop.abort(), 5);
    await expect(asked).rejects.toThrow();
    // Openings run one at a time: once this one has failed, the stopped one is over too.
    expect((await open("/no/such/folder")).status).toBe(400);
    expect((await fetch(`${app.url}/api/scan`)).status).toBe(404);
  });

  it("starts without a project and says so", async () => {
    const res = await fetch(`${app.url}/api/scan`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "no-project" });
    expect((await fetch(`${app.url}/api/questions`)).status).toBe(409);
  });

  it("opens a folder and serves its scan", async () => {
    const res = await open(medium);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ScanPayload;
    expect(body.docs).toHaveLength(10);
    const again = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
    expect(again.scannedAt).toBe(body.scannedAt);
  });

  it("keeps the open project when the new one cannot be read", async () => {
    const res = await open(path.join(medium, "no-such-folder"));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBeTruthy();
    const still = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
    expect(still.docs).toHaveLength(10);
  });

  it("switches to another project", async () => {
    const res = await open(small);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ScanPayload;
    expect(body.docs.length).not.toBe(10);
  });

  it("refuses other sites, other content types and empty input", async () => {
    expect((await open(medium, { origin: "https://evil.example" })).status).toBe(403);
    const form = await fetch(`${app.url}/api/open`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ input: medium }),
    });
    expect(form.status).toBe(415);
    expect((await open("  ")).status).toBe(400);
    expect((await open("x".repeat(501))).status).toBe(413);
  });
});

describe("repos read at a commit", () => {
  const read = (commit: string, subpath?: string) =>
    ({
      source: {
        type: "github",
        url: "https://github.com/acme/app",
        owner: "acme",
        repo: "app",
        commit,
        pinned: true,
        ...(subpath ? { subpath } : {}),
      },
    }) as unknown as ScanResult;
  const sha = "9da2d20f260b2d539cc5f7aa774694256399106e";

  it("are opened again from what was read, by full or short id", () => {
    const kept = [read(sha)];
    expect(keptFor(kept, `https://github.com/acme/app/commit/${sha}`)).toBe(kept[0]);
    expect(keptFor(kept, "https://github.com/Acme/App/commit/9da2d20")).toBe(kept[0]);
  });

  it("are not mixed up with another commit, folder or a branch", () => {
    const kept = [read(sha)];
    expect(keptFor(kept, "https://github.com/acme/app/commit/604527a")).toBeUndefined();
    expect(keptFor(kept, `https://github.com/acme/app/tree/${sha}/docs`)).toBeUndefined();
    expect(keptFor(kept, "https://github.com/acme/app")).toBeUndefined();
    expect(
      keptFor([read(sha, "docs")], `https://github.com/acme/app/commit/${sha}`),
    ).toBeUndefined();
  });
});

describe("a server others can reach", () => {
  let shared: RunningServer;
  beforeAll(async () => {
    shared = await serve({
      input: medium,
      port: 0,
      host: "0.0.0.0",
      webDir: null,
      watch: false,
      pickFolder: async () => "/",
    });
  });
  afterAll(async () => {
    await shared.close();
  });
  const post = (route: string, body: unknown) =>
    fetch(`${shared.url}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("serves the project it was started with", async () => {
    const res = await fetch(`${shared.url}/api/scan`);
    expect(((await res.json()) as ScanPayload).docs).toHaveLength(10);
  });

  it("tells the page it is hosted, so the page offers GitHub links only", async () => {
    expect(await (await fetch(`${shared.url}/api/info`)).json()).toEqual({
      hosted: true,
      given: true,
    });
  });

  it("won't open folders on the machine it runs on", async () => {
    const res = await post("/api/open", { input: "/etc" });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(/GitHub links only/);
    expect((await post("/api/pick-folder", {})).status).toBe(403);
    expect((await post("/api/idea/start", { folder: "/tmp", idea: {} })).status).toBe(403);
    expect((await post("/api/idea/progress", { folder: "/tmp" })).status).toBe(403);
  });

  it("connects agents through the published package, not its own path", async () => {
    const lines = (await (await fetch(`${shared.url}/api/idea/connect`)).json()) as ConnectPayload;
    expect(lines.command).toBe("npx -y giveitforma mcp");
    expect(lines.local).toBe(false);
    // Not published yet, so the page is told the lines don't work.
    expect(lines.works).toBe(process.env.FORMA_PACKAGE_PUBLISHED === "1");
  });
});

describe("reading the docs with a model", () => {
  let app: RunningServer;
  const asked: string[] = [];

  beforeAll(async () => {
    app = await serve({
      input: medium,
      webDir: null,
      port: 0,
      watch: false,
      readerCache: false,
      agent: {
        env: { GROQ_API_KEY: "test", FORMA_MODEL: "test-model" },
        probeLocal: false,
        // Names each doc's title a feature, at the line it is on.
        chat: async (_cfg, messages) => {
          const text = messages.at(-1)!.content ?? "";
          // Naming the code's parts (decision 029): each one "<folder> part".
          if (messages[0]!.content?.startsWith("You explain a software project")) {
            const ids = [...text.matchAll(/^id: (\S+)$/gm)].map((m) => m[1]!);
            return {
              content: JSON.stringify({
                about: "A task tracker.",
                parts: ids.map((id, i) => ({ id, name: `Part ${i + 1}`, summary: `Does ${id}.` })),
              }),
              toolCalls: [],
            };
          }
          const docs = text.split(/^=== Path: /m).slice(1);
          return {
            content: JSON.stringify({
              docs: docs.map((block) => {
                const path = block.split("\n")[0]!;
                asked.push(path);
                const title = block.match(/^(\d+)\| # (.+)$/m);
                return {
                  path,
                  items: title ? [{ type: "feature", name: title[2], line: Number(title[1]) }] : [],
                };
              }),
            }),
            toolCalls: [],
          };
        },
      },
    });
  });

  afterAll(() => app.close());

  it("reads the docs in the background, then builds the model from the reading", async () => {
    let body: ScanPayload | null = null;
    for (let i = 0; i < 50; i++) {
      body = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
      if (body.reading?.state === "done" && body.readBy) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    expect(body!.reading).toMatchObject({ state: "done", model: "test-model", failed: 0 });
    expect(body!.reading!.read).toBe(asked.length);
    expect(body!.readBy).toEqual({ model: "test-model", docs: asked.length });
    // Not the docs rules read exactly: spec-kit folders, logs.
    expect(asked).not.toContain("docs/progress.md");
    const read = body!.model.entities.filter((e) =>
      e.sources.some((s) => s.evidence === "read as a feature by test-model"),
    );
    expect(read.length).toBeGreaterThan(0);
  });

  it("then has the model name the code's parts, keeping their folders", async () => {
    let body: ScanPayload | null = null;
    for (let i = 0; i < 50; i++) {
      body = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
      if (body.codeMap.describedBy) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    expect(body!.codeMap.describedBy).toBe("test-model");
    expect(body!.codeMap.about).toBe("A task tracker.");
    const auth = body!.codeMap.parts.find((p) => p.id === "code:src/auth")!;
    expect(auth).toMatchObject({ name: "Auth", summary: "Does code:src/auth." });
    expect(auth.title).toMatch(/^Part \d+$/);
  });
});

describe("reading when a model is used up part way", () => {
  it("hands the docs left to the other model, and reads none twice", async () => {
    const by: Record<string, string[]> = { gemini: [], groq: [] };
    let calls = 0;
    const app = await serve({
      input: medium,
      webDir: null,
      port: 0,
      watch: false,
      readerCache: false,
      agent: {
        env: { GROQ_API_KEY: "q", GEMINI_API_KEY: "g" },
        probeLocal: false,
        list: async (cfg) => [
          { id: cfg.provider === "gemini" ? "gemini-3.8-flash" : "openai/gpt-oss-120b" },
        ],
        chat: async (cfg, messages) => {
          const text = messages.at(-1)!.content ?? "";
          const paths = text
            .split(/^=== Path: /m)
            .slice(1)
            .map((b) => b.split("\n")[0]!);
          // Gemini gets every doc at once and its answer is cut off; it reads the first half of
          // them, then is out for the day.
          if (cfg.provider === "gemini") {
            if (by.gemini!.length) throw new ModelError("used up", 429, undefined, true);
            if (++calls === 1) return { content: '{"docs": [', toolCalls: [] };
          }
          by[cfg.provider]!.push(...paths);
          return {
            content: JSON.stringify({ docs: paths.map((path) => ({ path, items: [] })) }),
            toolCalls: [],
          };
        },
      },
    });
    try {
      let body: ScanPayload | null = null;
      for (let i = 0; i < 50; i++) {
        body = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
        if (body.reading?.state === "done") break;
        await new Promise((r) => setTimeout(r, 40));
      }
      expect(body!.reading).toMatchObject({ state: "done", provider: "Groq", failed: 0 });
      expect(by.gemini).not.toHaveLength(0);
      expect(by.groq).toHaveLength(body!.reading!.total - by.gemini!.length);
      expect(by.groq!.some((p) => by.gemini!.includes(p))).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("says why every model stopped, not only the last", async () => {
    const app = await serve({
      input: medium,
      webDir: null,
      port: 0,
      watch: false,
      readerCache: false,
      agent: {
        env: { GROQ_API_KEY: "q", GEMINI_API_KEY: "g" },
        probeLocal: false,
        list: async (cfg) => [
          { id: cfg.provider === "gemini" ? "gemini-3.8-flash" : "openai/gpt-oss-120b" },
        ],
        chat: async (cfg) => {
          throw cfg.provider === "gemini"
            ? new ModelError("Not found.", 404)
            : new ModelError("Used up.", 429, undefined, true);
        },
      },
    });
    try {
      let body: ScanPayload | null = null;
      for (let i = 0; i < 50; i++) {
        body = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
        if (body.reading && body.reading.state !== "reading") break;
        await new Promise((r) => setTimeout(r, 40));
      }
      expect(body!.reading).toMatchObject({
        state: "failed",
        error: "gemini-3.8-flash: Not found. openai/gpt-oss-120b: Used up.",
      });
      // Ask still answers, with Forma's own reader.
      const res = await fetch(`${app.url}/api/agent/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: "What is the spec?" }),
      });
      const events = (await res.text())
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as { type: string; provider?: string });
      expect(events.some((e) => e.type === "error")).toBe(false);
      expect(events.filter((e) => e.type === "start").at(-1)?.provider).toBe("Forma");
      expect(events.at(-1)?.type).toBe("answer");
    } finally {
      await app.close();
    }
  });
});
