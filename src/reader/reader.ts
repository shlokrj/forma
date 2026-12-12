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
import { isDown, lastsLong } from "../agent/pool.js";
import type { Classification } from "../classify/classify.js";
import { featureFolder, isTemplate } from "../model/folders.js";
import type { ParsedDoc } from "../parse/types.js";
import {
  answersByPath,
  checkReading,
  docBlock,
  parseJson,
  PROMPT_VERSION,
  SYSTEM,
} from "./prompt.js";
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

/**
 * How much to send in one request, by provider. Free tiers count requests far more tightly than
 * tokens (Gemini allows a few a minute and a few dozen a day, but 250,000 tokens a minute), so
 * docs go together: a whole project in one or two requests. Groq counts tokens tightly, and a
 * small local model reads best a little at a time.
 */
export function budgetFor(provider: ModelConfig["provider"]): {
  /** Characters of docs in one request. */
  batch: number;
  /** Characters of one doc before it is shown as an outline. */
  doc: number;
  /** Docs in one request. */
  docs: number;
} {
  switch (provider) {
    case "gemini":
      return { batch: 240_000, doc: 60_000, docs: 40 };
    case "openrouter":
      return { batch: 60_000, doc: 24_000, docs: 10 };
    // About 8,000 tokens a minute on the free tier: a request of about 3,000 at a time.
    case "groq":
      return { batch: 12_000, doc: 12_000, docs: 4 };
    case "ollama":
      return { batch: 16_000, doc: 16_000, docs: 3 };
    default:
      return { batch: 48_000, doc: 24_000, docs: 8 };
  }
}

/** A whole project in one request takes a while to answer. */
const READ_TIMEOUT = 240_000;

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
    /** Readings another model already made, by path: these docs aren't read again. */
    have?: ReadonlyMap<string, DocReading>,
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
  /** Waited on before each request: the server holds reading while a question is answered. */
  gate?: () => Promise<void>;
  /** How much goes in one request; by provider unless given. */
  budget?: ReturnType<typeof budgetFor>;
  /** Called when reading stops because the model won't answer any more, with its last failure. */
  onStop?: (err: unknown) => void;
  /** For tests: how long a rate limit waits, in ms, given the seconds asked for. */
  wait?: (seconds: number, signal?: AbortSignal) => Promise<void>;
}): Reader {
  const { config } = opts;
  const chat = opts.chat ?? defaultChat;
  const dir = cacheDir(opts.env ?? process.env);
  const persist = opts.persist ?? true;
  const concurrency =
    opts.concurrency ??
    (config.provider === "ollama" || config.provider === "groq"
      ? 1
      : config.provider === "gemini"
        ? 2
        : 3);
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

  const budget = opts.budget ?? budgetFor(config.provider);

  /**
   * One request for a batch of docs, with up to three tries for a rate limit and one without
   * JSON mode. A batch whose answer can't be read (cut off, not JSON) is read again in halves.
   * Each doc's reading is kept as it comes, so a limit hit in the second half loses nothing.
   */
  const readBatch = async (
    batch: ReadableDoc[],
    keep: (doc: ReadableDoc, reading: DocReading) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: batch.map((d) => docBlock(d, d.content!, budget.doc)).join("\n\n"),
      },
    ];
    let json = true;
    for (let attempt = 0; ; attempt++) {
      try {
        // Questions come first: wait while one is being answered.
        await opts.gate?.();
        const reply = await chat(config, messages, null, signal, {
          json,
          temperature: 0,
          timeoutMs: READ_TIMEOUT,
        });
        const answers = answersByPath(
          parseJson(reply.content ?? ""),
          batch.map((d) => d.path),
        );
        for (const doc of batch) {
          const a = answers.get(doc.path);
          if (a) await keep(doc, { ...checkReading(a, doc, doc.content!), model: config.model });
        }
        return;
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err instanceof ModelError && err.status === 429 && !err.daily && attempt < 3) {
          await wait(Math.min(err.retryAfter ?? 15 * (attempt + 1), 65), signal);
          continue;
        }
        // Overloaded, which free models often are for a moment.
        if (err instanceof ModelError && isDown(err.status) && attempt < 2) {
          await wait(err.retryAfter ?? 5 * (attempt + 1), signal);
          continue;
        }
        // Some models refuse JSON mode; ask again without it.
        if (err instanceof ModelError && err.status === 400 && json) {
          json = false;
          continue;
        }
        if (!(err instanceof ModelError)) {
          // An answer that wasn't JSON, or was cut off: halves are shorter to answer.
          if (batch.length > 1) {
            const mid = Math.ceil(batch.length / 2);
            await readBatch(batch.slice(0, mid), keep, signal);
            await readBatch(batch.slice(mid), keep, signal);
            return;
          }
          if (attempt < 1) continue;
        }
        throw err;
      }
    }
  };

  /** Docs grouped into requests, in reading order, within the provider's budget. */
  const batchesOf = (docs: ReadableDoc[]): ReadableDoc[][] => {
    const batches: ReadableDoc[][] = [];
    let current: ReadableDoc[] = [];
    let size = 0;
    for (const doc of docs) {
      const n = Math.min(doc.content!.length, budget.doc) + 200;
      if (current.length && (size + n > budget.batch || current.length >= budget.docs)) {
        batches.push(current);
        current = [];
        size = 0;
      }
      current.push(doc);
      size += n;
    }
    if (current.length) batches.push(current);
    return batches;
  };

  const readAll: Reader["readAll"] = async (docs, progress, signal, have) => {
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
      const hit = have?.get(doc.path) ?? (await cached(doc));
      if (hit) out.set(doc.path, hit);
      else todo.push(doc);
    }
    const fromCache = out.size;
    let read = fromCache;
    let failed = 0;
    let lastError: string | undefined;
    const total = worth.length;
    progress({ read, total, failed, readings: out });

    const batches = batchesOf(todo);
    let next = 0;
    let stop = false;
    const keep = async (doc: ReadableDoc, reading: DocReading) => {
      await store(doc, reading);
      out.set(doc.path, reading);
      read++;
    };
    const left = (batch: ReadableDoc[]) => batch.filter((d) => !out.has(d.path)).length;
    const worker = async () => {
      while (!stop && !signal?.aborted && next < batches.length) {
        const batch = batches[next++]!;
        try {
          await readBatch(batch, keep, signal);
          failed += left(batch);
        } catch (err) {
          if (signal?.aborted) return;
          failed += left(batch);
          lastError = err instanceof Error ? err.message : String(err);
          // A refused key, a day's quota gone or a provider that is down fails every request
          // the same way: stop rather than spend what is left.
          const over = lastsLong(err) || (failed >= 5 && read === fromCache);
          if (over && !stop) {
            stop = true;
            opts.onStop?.(err);
          }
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
    await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker));
    // Docs never sent (stopped early) count as not read.
    const unsent = batches.slice(next).reduce((n, b) => n + b.length, 0);
    if (unsent && stop)
      progress({
        read,
        total,
        failed: failed + unsent,
        readings: out,
        ...(lastError ? { error: lastError } : {}),
      });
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
