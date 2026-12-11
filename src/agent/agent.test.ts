import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contextOf } from "../query/index.js";
import { scan, type ScanResult } from "../scan.js";
import { serve, type AgentEvent, type AgentStatus, type RunningServer } from "../server/server.js";
import { runAgent, type ChatFn } from "./agent.js";
import { localAnswer } from "./local.js";
import { pickModel, resolveConfig, type ChatMessage } from "./provider.js";
import { runTool, type ToolContext } from "./tools.js";

const medium = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../test/fixtures/medium",
);

let result: ScanResult;
let tc: ToolContext;

beforeAll(async () => {
  result = await scan(medium, { includeContent: true });
  tc = { scan: result, cx: contextOf(result) };
});

describe("tools", () => {
  it("search finds doc lines and entities, with path:line", async () => {
    const out = await runTool(tc, "search", { query: "session expiry" });
    expect(out).toMatch(/docs\/[\w./-]+\.md:\d+: .*[Ss]ession/);
  });

  it("read_doc numbers lines and finds docs by file name", async () => {
    const out = await runTool(tc, "read_doc", { path: "spec.md", start_line: 1, end_line: 3 });
    expect(out).toContain("docs/spec.md");
    expect(out).toContain("1| ---");
    expect(out.split("\n")).toHaveLength(4 + 1);
  });

  it("about and impact answer from the model with citations", async () => {
    const about = await runTool(tc, "about", { name: "API server" });
    expect(about).toMatch(/\[[\w./-]+:\d+\]/);
    const impact = await runTool(tc, "impact", { name: "Database" });
    expect(impact).toContain("API server");
  });

  it("says when a name is unknown, and refuses files the scan did not see", async () => {
    expect(await runTool(tc, "about", { name: "Quantum flux" })).toMatch(/Nothing|search/);
    expect(await runTool(tc, "read_code", { path: "../../etc/passwd" })).toMatch(/No source file/);
    expect(await runTool(tc, "nope", {})).toMatch(/no tool/);
  });

  it("checks lists the disagreements", async () => {
    expect(await runTool(tc, "checks", {})).toMatch(/contradicted|missing|stale/);
  });
});

describe("runAgent", () => {
  const config = { provider: "custom" as const, label: "Test", baseUrl: "x", model: "m" };

  it("looks things up, then answers", async () => {
    const seen: ChatMessage[][] = [];
    let call = 0;
    const chat: ChatFn = async (_cfg, messages) => {
      seen.push([...messages]);
      call++;
      if (call === 1) {
        return {
          content: null,
          toolCalls: [
            {
              id: "1",
              type: "function",
              function: { name: "search", arguments: '{"query":"session expiry"}' },
            },
          ],
        };
      }
      return { content: "<think>hm</think>Sessions last 7 days [docs/spec.md:5].", toolCalls: [] };
    };
    const events: AgentEvent[] = [];
    for await (const e of runAgent({
      question: "How long do sessions last?",
      tools: tc,
      config,
      chat,
    }))
      events.push(e);
    expect(events.map((e) => e.type)).toEqual(["start", "step", "answer"]);
    expect(events[1]).toMatchObject({ label: "Searched for “session expiry”" });
    expect(events[2]).toEqual({ type: "answer", text: "Sessions last 7 days [docs/spec.md:5]." });
    // The system prompt carries the overview; the tool result came back to the model.
    expect(seen[0]![0]!.content).toContain("docs/spec.md");
    expect(seen[1]!.at(-1)).toMatchObject({ role: "tool", tool_call_id: "1" });
  });

  it("asks for an answer without tools after the step limit", async () => {
    let withoutTools = 0;
    const chat: ChatFn = async (_cfg, _m, tools) => {
      if (!tools) {
        withoutTools++;
        return { content: "Done.", toolCalls: [] };
      }
      return {
        content: null,
        toolCalls: [{ id: "x", type: "function", function: { name: "checks", arguments: "" } }],
      };
    };
    const events: AgentEvent[] = [];
    for await (const e of runAgent({ question: "q", tools: tc, config, chat })) events.push(e);
    expect(withoutTools).toBe(1);
    expect(events.at(-1)).toEqual({ type: "answer", text: "Done." });
  });

  it("turns provider failures into a message", async () => {
    const chat: ChatFn = async () => {
      throw new Error("boom");
    };
    const events: AgentEvent[] = [];
    for await (const e of runAgent({ question: "q", tools: tc, config, chat })) events.push(e);
    expect(events.at(-1)).toEqual({ type: "error", message: "Couldn't reach Test: boom" });
  });
});

describe("choosing a provider and model", () => {
  it("prefers a saved key, then the environment, and FORMA_MODEL picks the model", async () => {
    const env = { GEMINI_API_KEY: "g", GROQ_API_KEY: "q", FORMA_MODEL: "m1" };
    const fromEnv = await resolveConfig({ saved: null, env, probeLocal: false });
    expect(fromEnv).toMatchObject({ source: "env", config: { provider: "groq", model: "m1" } });
    const fromSaved = await resolveConfig({
      saved: { provider: "openrouter", apiKey: "k" },
      env,
      probeLocal: false,
    });
    expect(fromSaved).toMatchObject({ source: "saved", config: { provider: "openrouter" } });
    expect(await resolveConfig({ saved: null, env: {}, probeLocal: false })).toBeNull();
  });

  it("picks a chat model that can use tools", () => {
    const gemini = [
      "gemini-embedding-001",
      "gemini-3.0-flash",
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-image",
    ].map((id) => ({ id }));
    expect(pickModel("gemini", gemini)).toBe("gemini-3.5-flash");
    const groq = ["whisper-large-v3", "llama-3.1-8b-instant", "openai/gpt-oss-120b"].map((id) => ({
      id,
    }));
    expect(pickModel("groq", groq)).toBe("openai/gpt-oss-120b");
    const openrouter = [
      { id: "paid/model", tools: true, context: 999999 },
      { id: "a/small:free", tools: true, context: 8000 },
      { id: "b/big:free", tools: true, context: 128000 },
      { id: "c/notools:free", tools: false, context: 1000000 },
    ];
    expect(pickModel("openrouter", openrouter)).toBe("b/big:free");
  });
});

describe("serve with an agent", () => {
  let fake: Server;
  let fakeUrl: string;
  let app: RunningServer;
  let configDir: string;
  const requests: { auth?: string; body: { model: string; tools?: unknown[] } }[] = [];

  beforeAll(async () => {
    // A stand-in for an OpenAI-style provider: one search, then an answer.
    fake = createServer((req, res) => {
      if (req.url === "/v1/models") {
        if (req.headers.authorization !== "Bearer good") {
          res.writeHead(401).end(JSON.stringify({ error: { message: "bad key" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "qwen3:8b" }] }));
        return;
      }
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString()));
      req.on("end", () => {
        const body = JSON.parse(raw) as { model: string; messages: { role: string }[] };
        requests.push({ auth: req.headers.authorization, body });
        const toolDone = body.messages.some((m) => m.role === "tool");
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: toolDone
                  ? { content: "The API server uses the database [docs/architecture.md:12]." }
                  : {
                      content: null,
                      tool_calls: [
                        {
                          id: "c1",
                          type: "function",
                          function: { name: "about", arguments: '{"name":"API server"}' },
                        },
                      ],
                    },
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
    fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
    configDir = await mkdtemp(path.join(tmpdir(), "forma-agent-"));
    app = await serve({
      input: medium,
      webDir: null,
      port: 0,
      watch: false,
      agent: { configPath: path.join(configDir, "agent.json"), env: {}, probeLocal: false },
    });
  });

  afterAll(async () => {
    await app.close();
    await new Promise((r) => fake.close(r));
    await rm(configDir, { recursive: true, force: true });
  });

  const post = (p: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(app.url + p, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("is not ready until a model is connected, and lists the free providers", async () => {
    const status = (await (await fetch(app.url + "/api/agent")).json()) as AgentStatus;
    expect(status.ready).toBe(false);
    expect(status.providers.map((p) => p.id)).toEqual(["groq", "gemini", "openrouter", "ollama"]);
    // Without one, Forma's own reader answers.
    const res = await post("/api/agent/ask", { question: "How long do sessions last?" });
    const events = (await res.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as AgentEvent);
    expect(events[0]).toMatchObject({ type: "start", provider: "Forma" });
    expect(events.at(-1)).toMatchObject({ type: "answer" });
  });

  it("refuses setup from another site and a provider it does not know", async () => {
    expect((await post("/api/agent/setup", {}, { origin: "https://evil.example" })).status).toBe(
      403,
    );
    expect((await post("/api/agent/setup", { provider: "mystery" })).status).toBe(400);
    expect((await post("/api/agent/setup", { provider: "groq" })).status).toBe(400);
  });

  it("checks the key, saves it for the user only, and answers with the steps it took", async () => {
    // Point the Groq entry at the fake provider for this test.
    const { PROVIDERS } = await import("./provider.js");
    const real = PROVIDERS.groq.baseUrl;
    PROVIDERS.groq.baseUrl = fakeUrl;
    try {
      const bad = await post("/api/agent/setup", { provider: "groq", apiKey: "wrong" });
      expect(bad.status).toBe(400);
      expect(((await bad.json()) as { error: string }).error).toMatch(/refused the key/);

      const ok = await post("/api/agent/setup", { provider: "groq", apiKey: "good" });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ ready: true, model: "qwen3:8b", source: "saved" });
      const file = path.join(configDir, "agent.json");
      expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
        provider: "groq",
        apiKey: "good",
      });
      expect((await stat(file)).mode & 0o777).toBe(0o600);

      const res = await post("/api/agent/ask", { question: "What does the API server use?" });
      expect(res.headers.get("content-type")).toContain("ndjson");
      const events = (await res.text())
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as AgentEvent);
      expect(events.map((e) => e.type)).toEqual(["start", "step", "answer"]);
      expect(events[1]).toMatchObject({ label: "Looked up API server" });
      expect(requests.at(-1)).toMatchObject({ auth: "Bearer good", body: { model: "qwen3:8b" } });
      expect(requests[0]!.body.tools?.length).toBeGreaterThan(5);

      const forget = await post("/api/agent/setup", { provider: null });
      expect(await forget.json()).toMatchObject({ ready: false });
      await expect(stat(file)).rejects.toThrow();
    } finally {
      PROVIDERS.groq.baseUrl = real;
    }
  });
});

describe("Forma's own reader", () => {
  const answer = async (q: string) => {
    const events: AgentEvent[] = [];
    for await (const e of localAnswer(tc, q)) events.push(e);
    const last = events.at(-1);
    return { events, text: last?.type === "answer" ? last.text : "" };
  };

  it("opens the doc a question names", async () => {
    const { text, events } = await answer("what's spec");
    expect(text).toContain("[docs/spec.md:1]");
    expect(text).toContain("Authentication, Tasks and Notifications");
    expect(events.some((e) => e.type === "step" && e.label === "Read docs/spec.md")).toBe(true);
  });

  it("finds both lines when the docs disagree on how long sessions last", async () => {
    const { text } = await answer("How long do sessions last?");
    expect(text).toContain("expire after 7 days. [docs/architecture.md:21]");
    expect(text).toContain("Session expiry: 24 hours [docs/spec.md:23]");
  });

  it("answers what the rules read, briefly, and what is left to build", async () => {
    expect((await answer("what breaks if I change the database")).text).toMatch(
      /^Changing Database affects/,
    );
    expect((await answer("what should I build next")).text).toContain(
      "Users can reset a forgotten password",
    );
  });

  it("says plainly when the docs don't mention something", async () => {
    expect((await answer("who is the ceo")).text).toMatch(/^The docs don't mention that/);
  });

  it("quotes plain text, not Markdown links", async () => {
    const { text } = await answer("how does authentication work");
    expect(text).not.toMatch(/\]\(design-system/);
    expect(text).toContain("Authentication is a feature");
  });
});
