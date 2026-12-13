import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { contextOf, type QueryContext } from "../query/index.js";
import { scan, type ScanResult } from "../scan.js";
import { runAgent, type AgentEvent, type ChatFn } from "./agent.js";
import { localAnswer } from "./local.js";
import type { ChatMessage } from "./provider.js";
import { parseScreen, pointsAtScreen, screenBrief, see, wantsSimple } from "./screen.js";

const medium = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../test/fixtures/medium",
);

let result: ScanResult;
let cx: QueryContext;

beforeAll(async () => {
  result = await scan(medium, { includeContent: true });
  cx = contextOf(result);
});

const answerOf = async (q: string, screen: unknown) => {
  const seen = see(parseScreen(screen)!, result, cx, result.codeMap);
  const events: AgentEvent[] = [];
  for await (const e of localAnswer({ scan: result, cx }, q, seen)) events.push(e);
  const last = events.at(-1);
  return last?.type === "answer" ? last.text : "";
};

describe("parseScreen", () => {
  it("keeps what it knows and drops the rest", () => {
    expect(
      parseScreen({ view: "architecture", from: "code", mode: "close", entity: "code:src" }),
    ).toEqual({ view: "architecture", from: "code", mode: "close", entity: "code:src" });
    expect(parseScreen({ view: "nowhere" })).toBeNull();
    expect(parseScreen("architecture")).toBeNull();
    expect(parseScreen({ view: "docs", from: "elsewhere", line: 3, doc: "" })).toEqual({
      view: "docs",
    });
    expect(parseScreen({ view: "docs", doc: "docs/spec.md", line: -2 })).toEqual({
      view: "docs",
      doc: "docs/spec.md",
    });
  });
});

describe("questions about the screen", () => {
  it("knows when a question points at it", () => {
    expect(pointsAtScreen("explain this in simple terms for me")).toBe(true);
    expect(pointsAtScreen("Explain")).toBe(true);
    expect(pointsAtScreen("How do sessions expire?")).toBe(false);
    expect(wantsSimple("explain this in simple terms")).toBe(true);
    expect(wantsSimple("explain this")).toBe(false);
  });

  it("explains the code part on screen, with its files and neighbours", async () => {
    const text = await answerOf("explain this in simple terms for me", {
      view: "architecture",
      from: "code",
      mode: "close",
      entity: "code:src/auth",
    });
    expect(text).toContain("**Auth**");
    expect(text).toContain("`src/auth/`");
    expect(text).toMatch(/It uses \*\*DB\*\*/);
    expect(text).toContain("**Server** uses it.");
    expect(text).toContain("[src/auth/session.ts:1]");
  });

  it("explains a doc entity on screen from the docs", async () => {
    const api = cx.model.entities.find((e) => e.name === "API server")!;
    const text = await answerOf("what is this?", { view: "architecture", entity: api.id });
    expect(text).toContain("**API server**");
    expect(text).toMatch(/\[docs\/[\w./-]+\.md:\d+\]/);
  });

  it("answers what the question names over what is on screen", async () => {
    const text = await answerOf("how does the Database work?", {
      view: "architecture",
      entity: "code:src/auth",
    });
    expect(text).not.toContain("`src/auth/`");
  });

  it("tells the model what is on screen", async () => {
    const seen = see(
      { view: "architecture", from: "code", mode: "close", entity: "code:src/auth" },
      result,
      cx,
      result.codeMap,
    );
    const brief = screenBrief(seen, result, cx);
    expect(brief).toContain("one part of the architecture up close, read from the code");
    expect(brief).toContain('"Auth"');
    expect(brief).toContain("Imported by: Server");

    let system = "";
    const chat: ChatFn = async (_cfg, messages: ChatMessage[]) => {
      system = String(messages[0]?.content ?? "");
      return { content: "It checks who you are.", toolCalls: [] };
    };
    const config = { provider: "custom" as const, label: "Test", baseUrl: "x", model: "m" };
    for await (const e of runAgent({
      question: "explain this",
      screen: brief,
      tools: { scan: result, cx },
      config,
      chat,
    }))
      void e;
    expect(system).toContain("On their screen:");
    expect(system).toContain("Parts of the code: Auth (src/auth)");
  });

  it("says what a project with no docs is from its code", async () => {
    const bare = { ...result, docs: [], model: { ...result.model, entities: [], relations: [] } };
    const events: AgentEvent[] = [];
    for await (const e of localAnswer(
      { scan: bare, cx: contextOf(bare) },
      "What is this project about?",
    ))
      events.push(e);
    const last = events.at(-1);
    const text = last?.type === "answer" ? last.text : "";
    expect(text).toContain("It has 4 source files, built with Fastify.");
    expect(text).toMatch(/^- \*\*Server\*\* \(`src\/server.ts`\) \[src\/server.ts:1\]$/m);
  });
});
