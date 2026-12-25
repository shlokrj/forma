import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readHandoffAt, writeAgentConfigs, writeHandoffAt } from "../idea/folder.js";
import {
  briefOf,
  HANDOFF_PATH,
  makeHandoff,
  readHandoff,
  type Brief,
  type DocsCheck,
  type IdeaHandoff,
} from "../idea/handoff.js";
import type { IdeaQuestion } from "../idea/types.js";
import { shapeByRules } from "../idea/rules.js";
import type { Drift, NextStep } from "../idea/build.js";
import { createMcp } from "./server.js";

const CHORES =
  "A phone app called Fairshare for roommates to split chores. People can add a chore, swap turns with someone and see who is behind. It reminds whoever is next.";

/** No model is reachable, so shaping falls back to Forma's rules. */
const NO_MODEL = { FORMA_LLM_BASE_URL: "", ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "" };

let root: string;
let id = 0;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "forma-mcp-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const mcp = () => createMcp({ root, env: NO_MODEL });
interface Rpc<T> {
  result: T;
  error?: { code: number; message: string };
}
async function call<T = Record<string, unknown>>(
  method: string,
  params: Record<string, unknown> = {},
) {
  return (await mcp().handle({ jsonrpc: "2.0", id: ++id, method, params })) as unknown as Rpc<T>;
}
interface ToolResult<S> {
  content: { text: string }[];
  isError?: boolean;
  structuredContent: S;
}
const tool = async <S = DocsCheck>(name: string, args: Record<string, unknown> = {}) =>
  (await call<ToolResult<S>>("tools/call", { name, arguments: args })).result;
interface Init {
  protocolVersion: string;
  capabilities: unknown;
  serverInfo: { name: string };
}
type Named = { name: string }[];

async function start() {
  const h = makeHandoff({ text: CHORES, form: shapeByRules(CHORES) });
  await writeHandoffAt(root, h);
  return h;
}

describe("the MCP server", () => {
  it("says what it speaks, and keeps to the version asked for", async () => {
    const { result } = await call<Init>("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(result.protocolVersion).toBe("2025-06-18");
    expect(result.capabilities).toEqual({ tools: {}, prompts: {}, resources: {} });
    expect(result.serverInfo.name).toBe("forma");
    expect(
      (await call<Init>("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion,
    ).toBe("2025-11-25");
  });

  it("answers no notification, and says when it doesn't know a method", async () => {
    expect(await mcp().handle({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect((await call("nope/never")).error?.code).toBe(-32601);
    expect(((await mcp().handle({ id: 1 })) as unknown as Rpc<null>).error?.code).toBe(-32600);
  });

  it("lists its tools, prompts and resources", async () => {
    const names = (await call<{ tools: Named }>("tools/list")).result.tools.map((t) => t.name);
    expect(names).toEqual([
      "idea_brief",
      "open_questions",
      "record_answer",
      "check_docs",
      "project_map",
      "next_step",
      "doc_drift",
      "shape_idea",
    ]);
    expect(
      (await call<{ prompts: Named }>("prompts/list")).result.prompts.map((p) => p.name),
    ).toEqual(["start", "check"]);
    expect((await call<{ resources: Named }>("resources/list")).result.resources).toHaveLength(2);
  });

  it("says plainly when there is no idea in the folder", async () => {
    const r = await tool("idea_brief");
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/no idea in this folder/);
  });

  it("gives the brief: the idea, what is open and each doc to write with its outline", async () => {
    const h = await start();
    const r = await tool<Brief>("idea_brief");
    const text = r.content[0]!.text;
    expect(text).toMatch(/^# Fairshare/);
    expect(text).toContain("> A phone app called Fairshare");
    for (const f of briefOf(h).files) expect(text).toContain(`### ${f.path}`);
    expect(text).toContain("Use this outline, which Forma reads exactly");
    expect(r.structuredContent.files.length).toBe(briefOf(h).files.length);
  });

  it("records an answer to a question Forma asked, and refuses one it didn't", async () => {
    const h = await start();
    const q = briefOf(h).open[0]!;
    const refused = await tool("record_answer", { question: "What colour is it?", answer: "Blue" });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain(q.ask);

    const ok = await tool("record_answer", {
      question: q.ask.toUpperCase(),
      answer: "  Just us  ",
    });
    expect(ok.isError).toBeUndefined();
    const saved = (await readHandoffAt(root)) as IdeaHandoff;
    expect(saved.answers).toContainEqual({ ask: q.ask, answer: "Just us" });
    const open = (
      await tool<{ open: IdeaQuestion[] }>("open_questions")
    ).structuredContent.open.map((x) => x.ask);
    expect(open).not.toContain(q.ask);
  });

  it("checks the docs: missing, then off, then written", async () => {
    const h = await start();
    const files = briefOf(h).files;
    let c = (await tool("check_docs")).structuredContent;
    expect(c.done).toBe(0);
    expect(c.files.every((f) => f.state === "missing")).toBe(true);

    // A spec with no features in it can't be drawn.
    await mkdir(path.join(root, "docs"), { recursive: true });
    await writeFile(path.join(root, "docs/spec.md"), "# Notes\n\nSome thoughts.\n");
    c = (await tool("check_docs")).structuredContent;
    const spec = c.files.find((f) => f.path === "docs/spec.md")!;
    expect(spec.state).toBe("off");
    expect(spec.note).toMatch(/no requirements in it/);

    // Each written from its outline.
    for (const f of files) {
      const body = (f.shape ?? `# ${path.basename(f.path, ".md")}\n\nWords.`)
        .replace(/\{Feature name\}/g, "Swap turns")
        .replace(/\{Part\}/g, "Phone app")
        .replace(/\{Another part\}/g, "Server")
        .replace(/\{Something you can see working or not\}/g, "Both people are told")
        .replace(/\{[^{}]+\}/g, "Words about this project.");
      await mkdir(path.dirname(path.join(root, f.path)), { recursive: true });
      await writeFile(path.join(root, f.path), body + "\n");
    }
    const done = await tool("check_docs");
    c = done.structuredContent;
    expect(c.files.filter((f) => f.state !== "written")).toEqual([]);
    expect(c.done).toBe(files.length);
    expect(done.content[0]!.text).toMatch(/Every doc is written/);
    expect(c.files.find((f) => f.path === "docs/spec.md")!.note).toMatch(/feature/);
  });

  it("finds a doc written somewhere else than asked", async () => {
    await start();
    await writeFile(
      path.join(root, "spec.md"),
      "# Spec\n\n## Features\n\n### Swap turns\n\n- [ ] Told\n",
    );
    const c = (await tool("check_docs")).structuredContent;
    expect(c.files.find((f) => f.path === "docs/spec.md")).toMatchObject({
      state: "elsewhere",
      at: "spec.md",
    });
  });

  it("shapes a new idea and starts it when there is none, but never writes over one", async () => {
    const r = await tool("shape_idea", { idea: CHORES });
    expect(r.content[0]!.text).toMatch(/Shaped by Forma's own rules, and saved/);
    expect(await readHandoffAt(root)).toMatchObject({ forma: "idea", text: CHORES });
    const again = await tool("shape_idea", { idea: "A web app to log my runs every morning" });
    expect(again.content[0]!.text).toMatch(/already an idea in this folder/);
    expect(((await readHandoffAt(root)) as IdeaHandoff).text).toBe(CHORES);
  });

  it("gives the prompt as the idea page builds it, as a prompt and as a resource", async () => {
    await start();
    const p = (
      await call<{ messages: { content: { text: string } }[] }>("prompts/get", { name: "start" })
    ).result;
    expect(p.messages[0]!.content.text).toMatch(/^I'm starting a new project called Fairshare/);
    const r = (
      await call<{ contents: { text: string }[] }>("resources/read", { uri: "forma://prompt" })
    ).result;
    expect(p.messages[0]!.content.text.startsWith(r.contents[0]!.text)).toBe(true);
  });
});

describe("the hand-off file", () => {
  it("reads back what was written, and refuses what isn't one", async () => {
    const h = await start();
    expect(JSON.parse(await readFile(path.join(root, HANDOFF_PATH), "utf8")).forma).toBe("idea");
    expect(await readHandoffAt(root)).toEqual(h);
    expect(readHandoff({ forma: "other" })).toHaveProperty("error");
    expect(readHandoff({ forma: "idea", version: 99 })).toMatchObject({ error: /newer Forma/ });
  });

  it("connects the agents, keeping what their config already has", async () => {
    await writeFile(
      path.join(root, ".mcp.json"),
      JSON.stringify({ mcpServers: { other: { command: "x" } }, keep: 1 }),
    );
    await mkdir(path.join(root, ".vscode"));
    await writeFile(path.join(root, ".vscode/mcp.json"), "{ not json");
    const cmd = { command: "node", args: ["/forma/cli.js", "mcp"] };
    const out = await writeAgentConfigs(root, cmd);
    expect(out.map((o) => o.state)).toEqual(["written", "kept"]);
    const claude = JSON.parse(await readFile(path.join(root, ".mcp.json"), "utf8"));
    expect(claude).toEqual({
      mcpServers: { other: { command: "x" }, forma: cmd },
      keep: 1,
    });
    expect(await readFile(path.join(root, ".vscode/mcp.json"), "utf8")).toBe("{ not json");
    expect((await writeAgentConfigs(root, cmd))[0]!.state).toBe("unchanged");
  });
});

describe("guiding the build", () => {
  it("finishes the docs the idea asked for before anything else", async () => {
    await start();
    const n = await tool<NextStep>("next_step");
    expect(n.structuredContent.stage).toBe("docs");
    expect(n.structuredContent.docs).toContain("docs/spec.md");
  });

  it("then builds the roadmap's next milestone, in order, with no idea needed", async () => {
    await writeFile(
      path.join(root, "ROADMAP.md"),
      "# Roadmap\n\n## Phase 1: Basics\n\n- [x] Sign in\n- [ ] Add a chore\n\n## Phase 2: Turns\n\n- [ ] Swap turns\n",
    );
    const n = (await tool<NextStep>("next_step")).structuredContent;
    expect(n.stage).toBe("build");
    expect(n.milestone?.name).toMatch(/Basics/);
    expect(n.work?.map((w) => w.name)).toEqual(["Add a chore"]);
    expect(n.work?.[0]?.at).toMatch(/^ROADMAP\.md:\d+$/);
  });

  it("names where the docs and the code disagree, with both lines", async () => {
    await mkdir(path.join(root, "src"));
    await writeFile(
      path.join(root, "README.md"),
      "# App\n\n## Sessions\n\nSessions expire after 24 hours.\n",
    );
    await writeFile(
      path.join(root, "src/session.ts"),
      "export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;\n",
    );
    const r = await tool<{ drift: Drift[] }>("doc_drift");
    const d = r.structuredContent.drift[0];
    expect(d?.status).toBe("contradicted");
    expect(d?.doc.at).toMatch(/^README\.md:\d+$/);
    expect(d?.found[0]?.at).toMatch(/^src\/session\.ts:1$/);
    expect((await tool<NextStep>("next_step")).structuredContent.stage).toBe("fix");
  });

  it("says so when nothing is left", async () => {
    await writeFile(path.join(root, "README.md"), "# App\n\nA small thing.\n");
    const n = await tool<NextStep>("next_step");
    expect(n.structuredContent.stage).toBe("done");
    expect((await tool<{ drift: Drift[] }>("doc_drift")).content[0]!.text).toMatch(/agree/);
  });
});
