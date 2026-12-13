/**
 * A model naming and describing the parts of the code map (decision 029), after GitDiagram: it
 * sees each part's folder, files and main symbols, and answers for the parts that exist only.
 * Every answer is checked; a part it gets wrong keeps its folder's name.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  ChatMessage,
  ChatOptions,
  ChatReply,
  ModelConfig,
  ToolSpec,
} from "../agent/provider.js";
import type { CodeMap } from "./map.js";
import type { CodeIndex } from "./types.js";

export interface PartWords {
  /** A plain name for what the part does, two or three words: "Sign-in", "Job queue". */
  name: string;
  /** What it does, in one sentence. */
  summary: string;
}

export interface CodeWords {
  /** The model that wrote them. */
  model: string;
  /** What the project is, in one sentence. */
  about?: string;
  parts: Record<string, PartWords>;
}

export const DESCRIBE_VERSION = 1;

const SYSTEM = `You explain a software project from its code. You get its parts: groups of source files by folder, each with an id, its folder, its files and the main names defined in them. For each part, give:
- "name": what the part does, in 1 to 4 plain words, sentence case, no folder paths, no file extensions (for example "Sign-in", "Job queue", "Web app", "Payments API")
- "summary": one plain sentence, at most 25 words, on what it does for the project, using only what the files and names show
Also give "about": one sentence on what the whole project does.
Only describe the ids given. Do not invent parts. Answer with JSON only: {"about": "...", "parts": [{"id": "...", "name": "...", "summary": "..."}]}`;

/** The request: every part, its files and the symbols they define, and the README's start. */
export function describePrompt(map: CodeMap, code: CodeIndex, readme: string | null): string {
  const symbols = new Map<string, string[]>();
  for (const s of code.symbols) {
    if (s.kind === "method") continue;
    const list = symbols.get(s.anchor.path) ?? [];
    if (list.length < 6) list.push(s.name);
    symbols.set(s.anchor.path, list);
  }
  const blocks = map.parts.map((p) => {
    const files = [
      ...p.key.map((k) => k.path),
      ...p.files.filter((f) => !p.key.some((k) => k.path === f)),
    ].slice(0, 14);
    const names = [...new Set(files.flatMap((f) => symbols.get(f) ?? []))].slice(0, 24);
    return [
      `id: ${p.id}`,
      `folder: ${p.folder || "(top of the repo)"}${p.shallow ? " (files directly in it)" : ""}`,
      `now called: ${p.name}`,
      `files (${p.files.length}): ${files.join(", ")}`,
      names.length ? `defines: ${names.join(", ")}` : "",
      p.routes ? `routes: ${p.routes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });
  const stack = [
    map.langs.map((l) => l.lang).join(", "),
    map.frameworks.length ? `frameworks: ${map.frameworks.join(", ")}` : "",
    map.services.length ? `services: ${map.services.map((s) => s.name).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  return [
    `Languages: ${stack}`,
    readme ? `README (start):\n${readme.slice(0, 2000)}` : "",
    `Parts:\n\n${blocks.join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s && s.length <= max ? s : null;
};

/** Keep what the model said about parts that exist, in the shape asked for. */
export function checkWords(map: CodeMap, answer: unknown, model: string): CodeWords {
  const ids = new Set(map.parts.map((p) => p.id));
  const out: CodeWords = { model, parts: {} };
  if (!answer || typeof answer !== "object") return out;
  const a = answer as { about?: unknown; parts?: unknown };
  const about = clean(a.about, 240);
  if (about) out.about = about;
  const used = new Set<string>();
  for (const item of Array.isArray(a.parts) ? a.parts : []) {
    if (!item || typeof item !== "object") continue;
    const { id, name, summary } = item as Record<string, unknown>;
    if (typeof id !== "string" || !ids.has(id) || out.parts[id]) continue;
    const n = clean(name, 32);
    const s = clean(summary, 220);
    // A name is a few words, not a path or a file; two parts can't share one.
    if (!n || !s || /[/\\]|\.\w{1,4}$/.test(n) || n.split(" ").length > 4) continue;
    if (used.has(n.toLowerCase())) continue;
    used.add(n.toLowerCase());
    out.parts[id] = { name: n[0]!.toUpperCase() + n.slice(1), summary: s };
  }
  return out;
}

/** The map with the model's names and sentences on the parts it described. */
export function applyWords(map: CodeMap, words: CodeWords | null): CodeMap {
  if (!words || !Object.keys(words.parts).length) return map;
  return {
    ...map,
    describedBy: words.model,
    ...(words.about ? { about: words.about } : {}),
    parts: map.parts.map((p) => {
      const w = words.parts[p.id];
      return w ? { ...p, title: w.name, summary: w.summary } : p;
    }),
  };
}

export type DescribeChat = (
  cfg: ModelConfig & { model: string },
  messages: ChatMessage[],
  tools: ToolSpec[] | null,
  signal?: AbortSignal,
  opts?: ChatOptions,
) => Promise<ChatReply>;

function cacheDir(env: Record<string, string | undefined>): string {
  if (env.FORMA_CACHE_DIR) return path.join(env.FORMA_CACHE_DIR, "code-words");
  const base = env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(base, "forma", "code-words");
}

function parseJson(text: string): unknown {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const fenced = body.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? body;
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in the answer");
  return JSON.parse(fenced.slice(start, end + 1)) as unknown;
}

/**
 * Ask the model once for the whole map, or use its earlier answer to the same request. Null when
 * there is nothing to describe or the answer has nothing usable.
 */
export async function describeCode(opts: {
  config: ModelConfig & { model: string };
  chat: DescribeChat;
  map: CodeMap;
  code: CodeIndex;
  readme: string | null;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
  persist?: boolean;
}): Promise<CodeWords | null> {
  const { config, map } = opts;
  if (!map.parts.length) return null;
  const prompt = describePrompt(map, opts.code, opts.readme);
  const key = createHash("sha256")
    .update(`${DESCRIBE_VERSION}\0${config.provider}\0${config.model}\0${prompt}`)
    .digest("hex")
    .slice(0, 32);
  const dir = cacheDir(opts.env ?? process.env);
  const file = path.join(dir, `${key}.json`);
  const persist = opts.persist ?? true;
  if (persist) {
    const hit = await readFile(file, "utf8").catch(() => null);
    if (hit) return JSON.parse(hit) as CodeWords;
  }
  const reply = await opts.chat(
    config,
    [
      { role: "system", content: SYSTEM },
      { role: "user", content: prompt },
    ],
    null,
    opts.signal,
    { json: true, temperature: 0, timeoutMs: 120_000 },
  );
  const words = checkWords(map, parseJson(reply.content ?? ""), config.model);
  if (!Object.keys(words.parts).length) return null;
  if (persist) {
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(words));
  }
  return words;
}
