import { ModelError } from "./provider.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contextOf } from "../query/index.js";
import { scan, type ScanResult } from "../scan.js";
import { serve, type AgentEvent, type RunningServer } from "../server/server.js";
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

  it("history says who did what, one person's commits, and who changed a folder", async () => {
    const at = (d: number) => `2026-11-${String(d).padStart(2, "0")}T12:00:00Z`;
    const h = {
      commits: [
        { sha: "a".repeat(40), at: at(3), by: 1, subject: "Add login", files: 2 },
        { sha: "b".repeat(40), at: at(2), by: 0, subject: "Write the spec", files: 1 },
        { sha: "c".repeat(40), at: at(1), by: 0, subject: "Start", files: 1 },
      ],
      people: [
        { name: "Ana Diaz", login: "anadiaz", commits: 2, first: at(1), last: at(2) },
        { name: "Mihir K", commits: 1, first: at(3), last: at(3) },
      ],
      files: {
        "docs/spec.md": [[0, 2]] as [number, number][],
        "src/auth/login.ts": [[1, 1]] as [number, number][],
      },
      more: false,
    };
    const ctx = { ...tc, history: async () => h };
    expect(await runTool(ctx, "history", {})).toMatch(/2 people made all 3 commits/);
    const mihir = await runTool(ctx, "history", { person: "mihir" });
    expect(mihir).toContain("[commit aaaaaaa] 2026-11-03 Mihir K: Add login");
    expect(mihir).toContain("src/auth/login.ts (1)");
    expect(await runTool(ctx, "history", { person: "zoe" })).toMatch(/Nobody called "zoe"/);
    expect(await runTool(ctx, "history", { path: "docs" })).toMatch(
      /Ana Diaz \(@anadiaz\): 2 changes, 100%/,
    );
    expect(await runTool(ctx, "history", { words: "login" })).toContain("Add login");
    expect(await runTool(tc, "history", {})).toMatch(/no git history/);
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
      return {
        content: "<think>hm</think>Sessions expire after 7 days [docs/architecture.md:21].",
        toolCalls: [],
      };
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
    expect(events[2]).toEqual({
      type: "answer",
      text: "Sessions expire after 7 days [docs/architecture.md:21].",
    });
    // The system prompt carries the overview; the tool result came back to the model.
    expect(seen[0]![0]!.content).toContain("docs/spec.md");
    expect(seen[1]!.at(-1)).toMatchObject({ role: "tool", tool_call_id: "1" });
  });

  it("asks again once when the answer says what nothing read backs, then leaves it out", async () => {
    const sent: ChatMessage[][] = [];
    let call = 0;
    const search = {
      content: null,
      toolCalls: [
        {
          id: "1",
          type: "function" as const,
          function: { name: "search", arguments: '{"query":"session expiry"}' },
        },
      ],
    };
    const chat: ChatFn = async (_cfg, messages) => {
      sent.push([...messages]);
      call++;
      if (call === 1) return search;
      if (call === 2)
        return { content: "Sessions live in Redis for 30 days [docs/spec.md:5].", toolCalls: [] };
      return {
        content: "Sessions expire after 7 days [docs/architecture.md:21]. Tom Lee chose this.",
        toolCalls: [],
      };
    };
    const events: AgentEvent[] = [];
    for await (const e of runAgent({
      question: "How long do sessions last?",
      tools: tc,
      config,
      chat,
    }))
      events.push(e);
    expect(events.map((e) => e.type)).toEqual(["start", "step", "step", "answer"]);
    expect(events[2]).toMatchObject({ label: "Checking its answer against what it read" });
    // It was told what didn't hold up.
    expect(sent[2]!.at(-1)!.content).toContain("Sessions live in Redis for 30 days");
    // The second answer is checked too, and not asked about again.
    expect(events[3]).toEqual({
      type: "answer",
      text: "Sessions expire after 7 days [docs/architecture.md:21].",
      left: 1,
    });
  });

  it("says it found nothing sure rather than an answer nothing backs", async () => {
    const chat: ChatFn = async () => ({
      content: "It uses Redis [docs/spec.md:5].",
      toolCalls: [],
    });
    const events: AgentEvent[] = [];
    for await (const e of runAgent({ question: "What store?", tools: tc, config, chat }))
      events.push(e);
    expect(events.at(-1)).toMatchObject({ type: "answer", left: 1 });
    expect((events.at(-1) as { text: string }).text).toMatch(/couldn't find a sure answer/);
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

  it("waits out a per-minute limit, but not a day's", async () => {
    let calls = 0;
    const waits: number[] = [];
    const chat: ChatFn = async () => {
      if (calls++ === 0) throw new ModelError("busy", 429, 12);
      return { content: "Done.", toolCalls: [] };
    };
    const events: AgentEvent[] = [];
    const wait = async (s: number) => void waits.push(s);
    for await (const e of runAgent({ question: "q", tools: tc, config, chat, wait }))
      events.push(e);
    expect(waits).toEqual([12]);
    expect(events[1]).toMatchObject({
      type: "step",
      label: "Waiting 12 s for a per-minute limit",
    });
    expect(events.at(-1)).toEqual({ type: "answer", text: "Done." });

    const daily: ChatFn = async () => {
      throw new ModelError("Test's free requests for today are used up.", 429, 30, true);
    };
    const out: AgentEvent[] = [];
    for await (const e of runAgent({ question: "q", tools: tc, config, chat: daily, wait }))
      out.push(e);
    expect(out.at(-1)).toMatchObject({ type: "error" });
    expect(waits).toEqual([12]);
  });

  it("answers with another model when one is used up for the day", async () => {
    const seen: { provider: string; roles: string[] }[] = [];
    const chat: ChatFn = async (cfg, messages) => {
      seen.push({ provider: cfg.label, roles: messages.map((m) => m.role) });
      if (cfg.label === "Other") return { content: "Done.", toolCalls: [] };
      if (seen.length > 1) throw new ModelError("used up", 429, undefined, true);
      const call = { name: "search", arguments: '{"query":"session"}' };
      return { content: null, toolCalls: [{ id: "1", type: "function", function: call }] };
    };
    const other = { ...config, label: "Other", model: "m2" };
    const events: AgentEvent[] = [];
    const next = async () => other;
    for await (const e of runAgent({ question: "q", tools: tc, config, chat, next }))
      events.push(e);
    // It starts from the question, with what the first model found told to it, not its tool calls.
    expect(seen.at(-1)).toEqual({ provider: "Other", roles: ["system", "user", "user"] });
    expect(events).toContainEqual({ type: "start", provider: "Other", model: "m2" });
    expect(events.at(-1)).toEqual({ type: "answer", text: "Done." });
  });

  it("asks again after a fumbled step, then answers in words with what it found", async () => {
    const garbled = () => new ModelError("fumbled", 400, undefined, undefined, true);
    const asked: (boolean | undefined)[] = [];
    let calls = 0;
    const chat: ChatFn = async (_cfg, _m, tools, _s, opts) => {
      asked.push(opts?.temperature !== undefined);
      calls++;
      if (calls === 1) throw garbled();
      if (calls === 2) return { content: "Fine.", toolCalls: [] };
      throw new Error("not reached");
    };
    const events: AgentEvent[] = [];
    for await (const e of runAgent({ question: "q", tools: tc, config, chat })) events.push(e);
    expect(events.at(-1)).toEqual({ type: "answer", text: "Fine." });
    // The second try is steadier.
    expect(asked).toEqual([false, true]);

    // Fumbling every time, with no other model: one last answer without tools.
    const tools: (unknown[] | null)[] = [];
    const always: ChatFn = async (_cfg, _m, t) => {
      tools.push(t);
      if (t) throw garbled();
      return { content: "From what I found.", toolCalls: [] };
    };
    const out: AgentEvent[] = [];
    for await (const e of runAgent({ question: "q", tools: tc, config, chat: always })) out.push(e);
    expect(tools.map((t) => !!t)).toEqual([true, true, true, false]);
    expect(out.at(-1)).toEqual({ type: "answer", text: "From what I found." });
  });

  it("asks another model at once when this one is busy for a minute", async () => {
    const waits: number[] = [];
    const chat: ChatFn = async (cfg) => {
      if (cfg.label === "Test") throw new ModelError("busy", 429, 20);
      return { content: "Done.", toolCalls: [] };
    };
    const other = { ...config, label: "Other", model: "m2" };
    const events: AgentEvent[] = [];
    for await (const e of runAgent({
      question: "q",
      tools: tc,
      config,
      chat,
      next: async () => other,
      wait: async (s) => void waits.push(s),
    }))
      events.push(e);
    expect(waits).toEqual([]);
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
  it("takes a key from the environment, and FORMA_MODEL picks the model", async () => {
    const env = { GEMINI_API_KEY: "g", GROQ_API_KEY: "q", FORMA_MODEL: "m1" };
    const fromEnv = await resolveConfig({ env, probeLocal: false });
    expect(fromEnv).toMatchObject({ source: "env", config: { provider: "groq", model: "m1" } });
    expect(await resolveConfig({ env: {}, probeLocal: false })).toBeNull();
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
  let reader: RunningServer;
  let withModel: RunningServer;
  const requests: { body: { model: string; tools?: unknown[] } }[] = [];

  beforeAll(async () => {
    // A stand-in for an OpenAI-style provider: one lookup, then an answer.
    fake = createServer((req, res) => {
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "qwen3:8b" }] }));
        return;
      }
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString()));
      req.on("end", () => {
        const body = JSON.parse(raw) as { model: string; messages: { role: string }[] };
        requests.push({ body });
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
    const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
    const common = { input: medium, webDir: null, port: 0, watch: false, read: false } as const;
    reader = await serve({ ...common, agent: { env: {}, probeLocal: false } });
    withModel = await serve({
      ...common,
      agent: { env: { FORMA_LLM_BASE_URL: base }, probeLocal: false },
    });
  });

  afterAll(async () => {
    await reader.close();
    await withModel.close();
    await new Promise((r) => fake.close(r));
  });

  const ask = async (app: RunningServer, question: string, headers: Record<string, string> = {}) =>
    fetch(app.url + "/api/agent/ask", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ question }),
    });
  const events = async (res: Response) =>
    (await res.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as AgentEvent);

  it("answers with Forma's own reader when no model is around", async () => {
    expect(await (await fetch(reader.url + "/api/agent")).json()).toEqual({ ready: false });
    const ev = await events(await ask(reader, "How long do sessions last?"));
    expect(ev[0]).toMatchObject({ type: "start", provider: "Forma" });
    expect(ev.at(-1)).toMatchObject({ type: "answer" });
  });

  it("uses a model from the environment, streaming the steps it took", async () => {
    expect(await (await fetch(withModel.url + "/api/agent")).json()).toMatchObject({
      ready: true,
      model: "qwen3:8b",
      source: "env",
    });
    const res = await ask(withModel, "What does the API server use?");
    expect(res.headers.get("content-type")).toContain("ndjson");
    const ev = await events(res);
    expect(ev.map((e) => e.type)).toEqual(["start", "step", "answer"]);
    expect(ev[1]).toMatchObject({ label: "Looked up API server" });
    expect(requests[0]!.body.tools?.length).toBeGreaterThan(5);
  });

  it("refuses questions from another site", async () => {
    expect((await ask(reader, "hi", { origin: "https://evil.example" })).status).toBe(403);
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
    expect((await answer("what's left to build")).text).toContain(
      "Users can reset a forgotten password",
    );
  });

  it("reads the roadmap for what to build next", async () => {
    const { text } = await answer("what should I build next");
    expect(text).toMatch(/^Next on the roadmap is \*\*v0\.1: private alpha\*\*, with 1 of 3 left/);
    expect(text).toContain("- Password reset [docs/roadmap.md:7]");
    expect(text).not.toContain("The docs also say");
  });

  it("says plainly when the docs don't mention something", async () => {
    expect((await answer("who is the ceo")).text).toMatch(/^The docs don't mention that/);
  });

  it("quotes plain text, not Markdown links", async () => {
    const { text } = await answer("how does authentication work");
    expect(text).not.toMatch(/\]\(design-system/);
    expect(text).toContain("**Authentication** is a feature");
  });
});
