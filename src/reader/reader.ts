/**
 * Reading a project's docs with a language model (decision 019): which docs, a few at a time,
 * waiting out rate limits, and a cache on disk keyed by the doc's text and the model, so a doc
 * is read once until it changes.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  chat as defaultChat,
  ModelError,
  type ChatMessage,
  type ChatOptions,
  type ChatReply,
  type ModelConfig,
  type ToolSpec,
} from "../agent/provider.js";
import type { Classification } from "../classify/classify.js";
import { featureFolder, isTemplate } from "../model/folders.js";
import type { ParsedDoc } from "../parse/types.js";
import { checkReading, parseJson, PROMPT_VERSION, SYSTEM, userMessage } from "./prompt.js";
import type { DocReading } from "./types.js";

export type ReaderChat = (
  cfg: ModelConfig & { model: string },
  messages: ChatMessage[],
  tools: ToolSpec[] | null,
  signal?: AbortSignal,
  opts?: ChatOptions,
) => Promise<ChatReply>;

export interface ReadableDoc extends ParsedDoc {
  classification: Classification;
  content?: string;
}

/** Docs one project reads at most; the rest keep the rules' reading. */
export const MAX_DOCS = 150;

/** Order to read docs in when there are more than `MAX_DOCS`: the ones that describe the product. */
const PRIORITY = [
  "spec",
  "architecture",
  "roadmap",
  "plan",
  "readme",
  "design-system",
  "adr",
  "other",
  "agent-instructions",
  "guide",
];

/**
 * Whether a model should read this doc. Rules already read some docs exactly: a spec-kit or Kiro
 * feature folder, a dated progress log or changelog, a template. Very short docs say too little.
 */
export function worthReading(doc: ReadableDoc): boolean {
  if (!doc.content || doc.wordCount < 30) return false;
  if (isTemplate(doc.path) || featureFolder(doc.path)) return false;
  const { kind, confidence } = doc.classification;
  if ((kind === "progress" || kind === "changelog") && confidence >= 0.6) return false;
  return true;
}

function cacheDir(env: Record<string, string | undefined>): string {
  if (env.FORMA_CACHE_DIR) return path.join(env.FORMA_CACHE_DIR, "readings");
  const base = env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(base, "forma", "readings");
}

export interface Reader {
  readonly config: ModelConfig & { model: string };
  /** A reading already made of this doc as it is now, from memory or disk. No request is sent. */
  cached(doc: ReadableDoc): Promise<DocReading | null>;
  /**
   * Read every doc worth reading that has no reading yet. Calls `progress` after each one. Docs
   * the model can't read are left out of the result; the rules' reading stands for them.
   */
  readAll(
    docs: ReadableDoc[],
    progress: (p: {
      read: number;
      total: number;
      failed: number;
      error?: string;
      /** Readings so far, by path. */
      readings: ReadonlyMap<string, DocReading>;
    }) => void,
    signal?: AbortSignal,
  ): Promise<Map<string, DocReading>>;
}

export function createReader(opts: {
  config: ModelConfig & { model: string };
  chat?: ReaderChat;
  env?: Record<string, string | undefined>;
  /** Requests at once. Ollama runs one at a time. */
  concurrency?: number;
  /** Store readings on disk. Default true. */
  persist?: boolean;
  /** For tests: how long a rate limit waits, in ms, given the seconds asked for. */
  wait?: (seconds: number, signal?: AbortSignal) => Promise<void>;
}): Reader {
  const { config } = opts;
  const chat = opts.chat ?? defaultChat;
  const dir = cacheDir(opts.env ?? process.env);
  const persist = opts.persist ?? true;
  const concurrency = opts.concurrency ?? (config.provider === "ollama" ? 1 : 3);
  const wait = opts.wait ?? sleep;
  const memory = new Map<string, DocReading>();
  let dirReady: Promise<unknown> | null = null;

  const keyOf = (doc: ReadableDoc) =>
    createHash("sha256")
      .update(`${PROMPT_VERSION}\0${config.provider}\0${config.model}\0${doc.path}\0`)
      .update(doc.content ?? "")
      .digest("hex")
      .slice(0, 32);

  const cached = async (doc: ReadableDoc): Promise<DocReading | null> => {
    if (!worthReading(doc)) return null;
    const key = keyOf(doc);
    const hit = memory.get(key);
    if (hit) return hit;
    if (!persist) return null;
    const text = await readFile(path.join(dir, `${key}.json`), "utf8").catch(() => null);
    if (!text) return null;
    try {
      const reading = JSON.parse(text) as DocReading;
      if (!Array.isArray(reading.items)) return null;
      memory.set(key, reading);
      return reading;
    } catch {
      return null;
    }
  };

  const store = async (doc: ReadableDoc, reading: DocReading) => {
    const key = keyOf(doc);
    memory.set(key, reading);
    if (!persist) return;
    dirReady ??= mkdir(dir, { recursive: true });
    await dirReady;
    await writeFile(path.join(dir, `${key}.json`), JSON.stringify(reading)).catch(() => {});
  };

  /** One doc, with up to three tries for rate limits and one without JSON mode. */
  const readOne = async (doc: ReadableDoc, signal?: AbortSignal): Promise<DocReading> => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM },
      { role: "user", content: userMessage(doc, doc.content!) },
    ];
    let json = true;
    for (let attempt = 0; ; attempt++) {
      try {
        const reply = await chat(config, messages, null, signal, { json, temperature: 0 });
        const checked = checkReading(parseJson(reply.content ?? ""), doc, doc.content!);
        return { ...checked, model: config.model };
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err instanceof ModelError && err.status === 429 && attempt < 3) {
          await wait(Math.min(err.retryAfter ?? 10 * (attempt + 1), 60), signal);
          continue;
        }
        // Some models refuse JSON mode; ask again without it.
        if (err instanceof ModelError && err.status === 400 && json) {
          json = false;
          continue;
        }
        // An answer that wasn't JSON: one more try.
        if (!(err instanceof ModelError) && attempt < 1) continue;
        throw err;
      }
    }
  };

  const readAll: Reader["readAll"] = async (docs, progress, signal) => {
    const out = new Map<string, DocReading>();
    const todo: ReadableDoc[] = [];
    const worth = docs
      .filter(worthReading)
      .sort(
        (a, b) =>
          rank(a.classification.kind) - rank(b.classification.kind) || b.wordCount - a.wordCount,
      )
      .slice(0, MAX_DOCS);
    for (const doc of worth) {
      const hit = await cached(doc);
      if (hit) out.set(doc.path, hit);
      else todo.push(doc);
    }
    let read = out.size;
    let failed = 0;
    let lastError: string | undefined;
    const total = worth.length;
    progress({ read, total, failed, readings: out });

    let next = 0;
    let stop = false;
    const worker = async () => {
      while (!stop && !signal?.aborted && next < todo.length) {
        const doc = todo[next++]!;
        try {
          const reading = await readOne(doc, signal);
          await store(doc, reading);
          out.set(doc.path, reading);
          read++;
        } catch (err) {
          if (signal?.aborted) return;
          failed++;
          lastError = err instanceof Error ? err.message : String(err);
          // A refused key or a provider that is down fails every doc the same way.
          if (err instanceof ModelError && (err.status === 401 || err.status === 403)) stop = true;
          if (failed >= 5 && read === 0) stop = true;
        }
        progress({
          read,
          total,
          failed,
          readings: out,
          ...(lastError ? { error: lastError } : {}),
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
    return out;
  };

  return { config, cached, readAll };
}

const rank = (kind: string) => {
  const i = PRIORITY.indexOf(kind);
  return i < 0 ? PRIORITY.length : i;
};

function sleep(seconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, seconds * 1000);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });
}
