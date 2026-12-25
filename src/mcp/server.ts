/**
 * `forma mcp`: an MCP server over stdio, so any coding agent can read the idea it is building,
 * ask Forma what is still open, record what the user settles, and check the docs it wrote
 * (decision 045). JSON-RPC 2.0, one message per line. It reads the folder and writes only inside
 * `.forma/`. `handle` is the whole protocol; `serveStdio` only moves lines.
 */
import { createInterface } from "node:readline";
import { createPool } from "../agent/pool.js";
import { docGraphToMermaid } from "../graph/docgraph.js";
import { MAX_IDEA, shapeIdea } from "../idea/index.js";
import { readHandoffAt, writeHandoffAt } from "../idea/folder.js";
import { docDrift, driftText, nextStep, nextText } from "../idea/build.js";
import {
  briefOf,
  checkDocs,
  HANDOFF_PATH,
  makeHandoff,
  openQuestions,
  promptOf,
  withAnswer,
  type Brief,
  type DocsCheck,
  type IdeaHandoff,
} from "../idea/handoff.js";
import { VERSION } from "../index.js";
import { scan } from "../scan.js";

/** The versions of MCP this server speaks, newest first. */
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export interface McpOptions {
  /** The project folder. */
  root: string;
  env?: NodeJS.ProcessEnv;
}

type Json = Record<string, unknown>;
interface Request {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Json;
}

const INSTRUCTIONS = `Forma gave this project's idea its form: what it does, its parts, what is undecided, and the Markdown docs to write before any code. Call idea_brief first and follow it. Ask the user the open questions instead of guessing, and record what they settle with record_answer. When you think the docs are done, call check_docs and fix what it says until every file is written. Once they are, and while building, call next_step before each piece of work, and doc_drift to keep the docs and the code saying the same thing.`;

const NO_IDEA = `There is no idea in this folder yet (${HANDOFF_PATH} is missing). Start one from Forma's idea page with "Start it in a folder", run \`forma idea "…" --start\` here, or call shape_idea with the idea in the user's words.`;

export const TOOLS = [
  {
    name: "idea_brief",
    title: "The idea and the docs to write",
    description:
      "The project's idea as Forma shaped it: what it does, its features and parts, what the user settled, what is still open, the rules the docs must state, and each Markdown file to write with what it should cover and the outline Forma reads exactly. Call this before writing anything.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "open_questions",
    title: "What is still undecided",
    description:
      "The questions the idea leaves open, each with what depends on it and likely answers. Ask the user these rather than deciding for them.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "record_answer",
    title: "Record what the user settled",
    description:
      "Records the user's answer to one of Forma's open questions, so the idea and Forma's idea page keep it. Only for questions open_questions lists, and only with what the user said.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The question, as open_questions gives it." },
        answer: { type: "string", description: "What the user said, in their words." },
      },
      required: ["question", "answer"],
    },
  },
  {
    name: "check_docs",
    title: "Check the docs against the idea",
    description:
      "Scans the folder and says, for each doc the idea asked for, whether it is written, missing, or not read as the kind of doc asked for (so Forma can't draw it), and what Forma read in it. Call it when you think the docs are done, and fix what it reports.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "project_map",
    title: "The map of the docs",
    description:
      "The docs written so far and the links between them, as a Mermaid flowchart, as Forma draws them.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "next_step",
    title: "What to do next",
    description:
      "What to work on next in this folder, from its docs and code: the docs the idea asked for that aren't written as asked, then where the docs and the code disagree, then the roadmap's next milestone and its work left, then requirements not checked off. Call it before starting work, and again after each piece is done.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "doc_drift",
    title: "Where the docs and the code disagree",
    description:
      "Every place Forma finds the docs and the code disagreeing (a value, a path, work marked done with no code for it), with the doc's line and what was found and where. Fix whichever side is wrong; never change a doc only to match the code without saying so.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "shape_idea",
    title: "Shape a new idea",
    description:
      "Gives an idea its form from the user's own words, by a connected model or by Forma's rules, and starts it in this folder when none is here. Use it when the user describes a project in the chat and there is no idea yet.",
    inputSchema: {
      type: "object",
      properties: {
        idea: { type: "string", description: "The idea, in the user's own words." },
      },
      required: ["idea"],
    },
  },
] as const;

const PROMPTS = [
  {
    name: "start",
    title: "Write the docs for this idea",
    description: "Have the agent write the docs the idea asks for, asking what is open.",
  },
  {
    name: "check",
    title: "Check the docs against the idea",
    description: "Have the agent check the docs it wrote and fix what is off.",
  },
] as const;

const RESOURCES = [
  {
    uri: "forma://idea",
    name: "idea",
    title: "The idea",
    description: `The hand-off Forma wrote (${HANDOFF_PATH}).`,
    mimeType: "application/json",
  },
  {
    uri: "forma://prompt",
    name: "prompt",
    title: "The prompt",
    description: "The prompt Forma built from the idea, as the idea page shows it.",
    mimeType: "text/markdown",
  },
] as const;

const lines = (xs: string[]) => xs.filter((x) => x !== "").join("\n");

export function briefText(b: Brief): string {
  return lines([
    `# ${b.name ?? "The idea"}`,
    "",
    b.summary,
    "",
    "## In the user's words",
    b.idea
      .trim()
      .split(/\r?\n/)
      .map((l) => `> ${l}`)
      .join("\n"),
    "",
    b.features.length ? "## What it does" : "",
    ...b.features.map((f) => `- **${f.name}**: ${f.what}`),
    b.parts.length ? "\n## Its parts (suggestions; argue with them if they don't fit)" : "",
    ...b.parts.map(
      (p) => `- **${p.name}**: ${p.what}${p.uses.length ? ` Uses ${p.uses.join(", ")}.` : ""}`,
    ),
    b.settled.length ? "\n## Settled" : "",
    ...b.settled.map((a) => `- ${a.ask} ${a.answer}`),
    b.open.length ? "\n## Still open: ask the user" : "",
    ...b.open.map(
      (q) => `- ${q.ask} (${q.why})${q.options.length ? ` Likely: ${q.options.join("; ")}.` : ""}`,
    ),
    b.rules.length ? "\n## The docs must say" : "",
    ...b.rules.map((r) => `- In ${r.file}: ${r.text}`),
    `\n## Write ${b.files.length === 1 ? "this doc" : `these ${b.files.length} docs`}`,
    ...b.files.flatMap((f) => [
      `\n### ${f.path}`,
      f.why,
      ...f.covers.map((c) => `- ${c}`),
      f.shape
        ? `\nUse this outline, which Forma reads exactly:\n\n\`\`\`markdown\n${f.shape}\n\`\`\``
        : "",
    ]),
  ]);
}

export function checkText(c: DocsCheck): string {
  const mark = { written: "done", elsewhere: "done", missing: "missing", off: "off" } as const;
  return lines([
    `${c.done} of ${c.total} docs written as asked.`,
    "",
    ...c.files.map((f) => `- ${f.path}: ${mark[f.state]}. ${f.note}`),
    c.more.length ? `\nAlso in the folder: ${c.more.join(", ")}.` : "",
    c.done === c.total
      ? "\nEvery doc is written. Tell the user they can open the folder in Forma to see the project."
      : "",
  ]);
}

const text = (t: string, isError = false) => ({
  content: [{ type: "text", text: t }],
  ...(isError && { isError: true }),
});

export function createMcp(opts: McpOptions) {
  const { root } = opts;
  const env = opts.env ?? process.env;

  const idea = async (): Promise<IdeaHandoff | { error: string }> => {
    const h = await readHandoffAt(root);
    return h ?? { error: NO_IDEA };
  };
  const read = () => scan(root, { respectGitignore: true });

  async function callTool(name: string, args: Json) {
    if (name === "shape_idea") {
      const words = typeof args.idea === "string" ? args.idea.trim() : "";
      if (words.split(/\s+/).length < 3 || words.length > MAX_IDEA)
        return text(`Describe the idea in a sentence or more, up to ${MAX_IDEA} characters.`, true);
      const form = await shapeIdea({ text: words, pool: createPool({ env }) });
      const there = await readHandoffAt(root);
      const by = form.by ? `${form.by.provider} (${form.by.model})` : "Forma's own rules";
      if (there) {
        const b = briefOf(makeHandoff({ text: words, form }));
        return text(
          `Shaped by ${by}. There is already an idea in this folder, so this one was not saved.\n\n${briefText(b)}`,
        );
      }
      const h = makeHandoff({ text: words, form });
      await writeHandoffAt(root, h);
      return text(`Shaped by ${by}, and saved to ${HANDOFF_PATH}.\n\n${briefText(briefOf(h))}`);
    }
    // These need no idea: they guide the build of any project.
    if (name === "doc_drift") {
      const drift = docDrift(await read());
      return { ...text(driftText(drift)), structuredContent: { drift } };
    }
    if (name === "next_step") {
      const [h, scanned] = await Promise.all([readHandoffAt(root), read()]);
      const docs = h && !("error" in h) ? checkDocs(h, scanned) : undefined;
      const n = nextStep(scanned, docs);
      return { ...text(nextText(n)), structuredContent: n };
    }
    const h = await idea();
    if ("error" in h) return text(h.error, true);
    switch (name) {
      case "idea_brief":
        return { ...text(briefText(briefOf(h))), structuredContent: briefOf(h) };
      case "open_questions": {
        const open = openQuestions(h);
        return {
          ...text(
            open.length
              ? open
                  .map(
                    (q) =>
                      `- ${q.ask}\n  Why it matters: ${q.why}${q.options.length ? `\n  Likely: ${q.options.join("; ")}` : ""}`,
                  )
                  .join("\n")
              : "Nothing is open: every question Forma asked is settled.",
          ),
          structuredContent: { open },
        };
      }
      case "record_answer": {
        const next = withAnswer(
          h,
          typeof args.question === "string" ? args.question : "",
          typeof args.answer === "string" ? args.answer : "",
        );
        if ("error" in next) return text(next.error, true);
        await writeHandoffAt(root, next);
        const left = openQuestions(next).length;
        return text(
          `Recorded. ${left ? `${left} ${left === 1 ? "question is" : "questions are"} still open.` : "Nothing is open now."}`,
        );
      }
      case "check_docs": {
        const c = checkDocs(h, await read());
        return { ...text(checkText(c)), structuredContent: c };
      }
      case "project_map":
        return text(docGraphToMermaid((await read()).graph));
      default:
        return text(`Forma has no tool called ${name}.`, true);
    }
  }

  async function getPrompt(name: string) {
    const h = await idea();
    if ("error" in h) throw new RpcError(-32602, h.error);
    if (name === "start")
      return {
        description: "Write the docs for this idea",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `${promptOf(h)}\n\nForma is connected: ask me what open_questions lists before deciding it, record what I settle with record_answer, and finish with check_docs.`,
            },
          },
        ],
      };
    if (name === "check")
      return {
        description: "Check the docs against the idea",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Call Forma's check_docs, then fix every doc it reports as missing or off, following the outline in idea_brief. Repeat until every doc is written.",
            },
          },
        ],
      };
    throw new RpcError(-32602, `Forma has no prompt called ${name}`);
  }

  async function readResource(uri: string) {
    const h = await idea();
    if ("error" in h) throw new RpcError(-32002, h.error);
    if (uri === "forma://idea")
      return {
        contents: [{ uri, mimeType: "application/json", text: JSON.stringify(h, null, 2) }],
      };
    if (uri === "forma://prompt")
      return { contents: [{ uri, mimeType: "text/markdown", text: promptOf(h) }] };
    throw new RpcError(-32002, `Forma has no resource ${uri}`);
  }

  /** Answers one message; null for a notification, which gets no answer. */
  async function handle(msg: unknown): Promise<Json | null> {
    if (typeof msg !== "object" || msg === null || (msg as Request).jsonrpc !== "2.0")
      return reply(null, undefined, new RpcError(-32600, "Not a JSON-RPC 2.0 message"));
    const { id, method, params = {} } = msg as Request;
    const notification = id === undefined;
    try {
      const result = await dispatch(method, params);
      return notification ? null : reply(id ?? null, result);
    } catch (err) {
      if (notification) return null;
      return reply(
        id ?? null,
        undefined,
        err instanceof RpcError ? err : new RpcError(-32603, (err as Error).message),
      );
    }
  }

  async function dispatch(method: string, params: Json): Promise<unknown> {
    switch (method) {
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        return {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: {}, prompts: {}, resources: {} },
          serverInfo: { name: "forma", title: "Forma", version: VERSION },
          instructions: INSTRUCTIONS,
        };
      }
      case "ping":
        return {};
      case "notifications/initialized":
      case "notifications/cancelled":
        return {};
      case "tools/list":
        return { tools: TOOLS };
      case "tools/call": {
        const name = typeof params.name === "string" ? params.name : "";
        const args =
          typeof params.arguments === "object" && params.arguments !== null
            ? (params.arguments as Json)
            : {};
        try {
          return await callTool(name, args);
        } catch (err) {
          return text(`Forma couldn't do that: ${(err as Error).message}`, true);
        }
      }
      case "prompts/list":
        return { prompts: PROMPTS };
      case "prompts/get":
        return getPrompt(typeof params.name === "string" ? params.name : "");
      case "resources/list":
        return { resources: RESOURCES };
      case "resources/read":
        return readResource(typeof params.uri === "string" ? params.uri : "");
      default:
        throw new RpcError(-32601, `Forma doesn't know ${method}`);
    }
  }

  return { handle };
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

function reply(id: string | number | null, result?: unknown, error?: RpcError): Json {
  return error
    ? { jsonrpc: "2.0", id, error: { code: error.code, message: error.message } }
    : { jsonrpc: "2.0", id, result };
}

/** Runs the server on stdin and stdout until stdin closes. Logs go to stderr only. */
export async function serveStdio(opts: McpOptions): Promise<void> {
  const { handle } = createMcp(opts);
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending: Promise<void>[] = [];
  for await (const line of input) {
    if (!line.trim()) continue;
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        }) + "\n",
      );
      continue;
    }
    const batch = Array.isArray(msg) ? msg : [msg];
    for (const m of batch)
      pending.push(
        handle(m).then((r) => {
          if (r) process.stdout.write(JSON.stringify(r) + "\n");
        }),
      );
  }
  await Promise.all(pending);
}
