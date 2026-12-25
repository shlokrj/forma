import { existsSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAgent, type ChatFn, type Turn } from "../agent/agent.js";
import { localAnswer } from "../agent/local.js";
import { parseScreen, screenBrief, see, type Screen } from "../agent/screen.js";
import { createPool, lastsLong, modelKey, type ReadyModel } from "../agent/pool.js";
import { chat as providerChat, type ConfigSource, type listModels } from "../agent/provider.js";
import { applyWords, describeCode, type CodeWords } from "../code/describe.js";
import { askIdea, shapeIdea } from "../idea/shape.js";
import {
  connectLines,
  PACKAGE,
  readHandoffAt,
  serverCommand,
  writeAgentConfigs,
  writeHandoffAt,
} from "../idea/folder.js";
import {
  checkDocs,
  HANDOFF_PATH,
  ideaInDocs,
  makeHandoff,
  openQuestions,
  readHandoff,
  type DocsCheck,
  type IdeaInDocs,
} from "../idea/handoff.js";
import {
  MAX_ANSWER,
  MAX_ANSWERS,
  MAX_IDEA,
  MAX_QUESTION,
  type IdeaAnswer,
  type IdeaForm,
  type IdeaTurn,
} from "../idea/types.js";
import { ask, contextOf, suggest, type AskResult, type QueryContext } from "../query/index.js";
import { remodel, scan, type ScanOptions, type ScanResult, type ScannedDoc } from "../scan.js";
import { createReader, type Reader } from "../reader/reader.js";
import type { DocReading, ReadingStatus } from "../reader/types.js";
import { CANT_READ, isCommitRef, parseGithubUrl } from "../ingest/github.js";
import { readHistory, type History } from "../ingest/history.js";
import {
  exchangeCode,
  forget,
  GITHUB,
  installationsOf,
  revoke,
  githubAppFrom,
  isPrivateRepo,
  cantRead,
  liveToken,
  reposOf,
  loginsOf,
  signedOut,
  signInUrl,
  statusOf,
  userOf,
  type GithubApp,
  type GithubEndpoints,
  type GithubRepo,
  type GithubSignIn,
  type GithubStatus,
} from "./githubAuth.js";
import { randomBytes } from "node:crypto";
import { keeper } from "./keep.js";
import { createSessions, overHttps } from "./sessions.js";
import { pickFolder } from "./pickFolder.js";
import { watchSource, type WatchOptions } from "./watch.js";

/** What the web app receives from GET /api/scan. Doc text is fetched separately. */
export interface ScanPayload extends Omit<ScanResult, "docs" | "code"> {
  docs: Omit<ScannedDoc, "content">[];
  scannedAt: string;
  /** How the server notices changes: a watched folder, a polled GitHub branch, or not at all. */
  live: "watching" | "polling" | "off";
  /** A model reading the docs (decision 019); updates come as "reading" events. */
  reading?: ReadingStatus;
}

export type { ReadingStatus };

/** GET /api/info: how this Forma runs. */
/** How to connect a coding agent to Forma's MCP server (decision 045). */
export interface ConnectPayload {
  /** The command that starts the server. */
  command: string;
  claude: string;
  codex: string;
  /** `.vscode/mcp.json`, and the `mcpServers` form Cursor and others read. */
  vscode: string;
  cursor: string;
  /** Started from this checkout, not the published package, so the lines work here only. */
  local: boolean;
  /**
   * Whether the lines work as given: always on the user's own computer; on a hosted Forma only
   * once the package is published (`FORMA_PACKAGE_PUBLISHED=1`), so the page never shows a line
   * that fails.
   */
  works: boolean;
}

/** What starting an idea in a folder wrote. */
export interface StartPayload {
  root: string;
  wrote: { file: string; for: string; state: "written" | "kept" | "unchanged"; note?: string }[];
}

/** How the agent is getting on in a folder an idea was started in (POST /api/idea/progress). */
export interface ProgressPayload {
  root: string;
  /** The picked docs, as Forma reads them in the folder now. */
  check: DocsCheck;
  /** The idea's parts and features the docs draw so far, and what they add. */
  drawn: IdeaInDocs;
  /** What is settled in `.forma/idea.json`, the agent's answers included. */
  answers: IdeaAnswer[];
  /** Questions Forma asked that are still open there. */
  open: number;
}

export interface InfoPayload {
  /** Reached over the network (a hosted site): it opens GitHub links only, not folders. */
  hosted: boolean;
  /** Started with a project (`forma serve ./repo`), so a first visit goes straight to it. */
  given: boolean;
}

export type { GithubRepo, GithubStatus, History };
export type { Commit as HistoryCommit, Person } from "../ingest/history.js";

/** GET /api/history: the open project's recent commits and who made them (decision 035). */
export interface HistoryPayload {
  history: History | null;
}

/** GET /api/github/repos: the repos the visitor's sign-in can read. */
export interface ReposPayload {
  repos: GithubRepo[];
}

/** Sent on GET /api/events (server-sent events) after every new scan. */
export interface ScanEvent {
  scannedAt: string;
  /** What set it off: "manual", "src/auth/session.ts changed", "new commit 1a2b3c4". */
  reason: string;
}

export interface DocPayload {
  doc: Omit<ScannedDoc, "content">;
  content: string;
}

/** GET /api/questions: questions the current docs can answer, built from their own names. */
export interface QuestionsPayload {
  questions: string[];
}

export type { AskResult, IdeaAnswer, IdeaForm, IdeaTurn };
export type { AgentEvent } from "../agent/agent.js";

/** GET /api/agent: whether a language model answers Ask, or Forma's own reader. */
export interface AgentStatus {
  /** A model was found (an API key in the environment, or Ollama running). */
  ready: boolean;
  provider?: string;
  model?: string;
  source?: ConfigSource;
  /** Why a model that was found does not answer. */
  error?: string;
}

/** A source file, for showing code that verification points at. */
export interface FilePayload {
  path: string;
  content: string;
}

/** Source files bigger than this are not sent to the browser. */
const MAX_FILE_BYTES = 1024 * 1024;

export interface ServeOptions {
  /** The folder or GitHub repo to open. Without one, the app asks for a project. */
  input?: string;
  scanOptions?: ScanOptions;
  /** Folder with the built web app. Defaults to the bundled `dist/web`. */
  webDir?: string | null;
  port?: number;
  /** Interface to bind. Defaults to loopback so docs are never exposed on the network. */
  host?: string;
  /** Scan again when files change (or a GitHub branch gets a commit). Default true. */
  watch?: boolean | WatchOptions;
  /** Opens the system's folder dialog. Tests swap it out. */
  pickFolder?: () => Promise<string | null>;
  /** Where the agent's model comes from. Tests swap these out. */
  agent?: {
    env?: Record<string, string | undefined>;
    /** Look for Ollama on this computer. Default true. */
    probeLocal?: boolean;
    /** For tests: the models a provider offers. */
    list?: typeof listModels;
    chat?: ChatFn;
  };
  /** Read the docs with the agent's model when there is one (decision 019). Default true. */
  read?: boolean;
  /** Keep readings on disk between runs. Default true; tests turn it off. */
  readerCache?: boolean;
  /**
   * Private repos (decision 033). The GitHub App people sign in through (from FORMA_GITHUB_* in
   * the environment by default), and where GitHub is, for tests.
   */
  github?: { app?: GithubApp | null; endpoints?: GithubEndpoints; publicUrl?: string };
  /** On a hosted Forma, how many visitors have a project open at once, and for how long. */
  sessions?: { max?: number; idleMs?: number };
}

export interface RunningServer {
  server: Server;
  url: string;
  close(): Promise<void>;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

/** Find the built web app next to the compiled cli (dist/web) or from source (../dist/web). */
export function defaultWebDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.join(here, "..", "web"), path.join(here, "..", "..", "dist", "web")];
  return candidates.find((dir) => existsSync(path.join(dir, "index.html"))) ?? null;
}

const NOT_BUILT_PAGE = `<!doctype html><meta charset="utf-8"><title>forma</title>
<body style="font:15px/1.5 system-ui;margin:3rem;max-width:40rem">
<h1>forma</h1><p>The web app has not been built yet. Run <code>pnpm build</code>,
or <code>pnpm dev:web</code> for development. The api is available at
<a href="/api/scan">/api/scan</a>.</p></body>`;

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(data);
}

function toPayload(
  { code: _code, ...result }: ScanResult,
  scannedAt: Date,
  live: ScanPayload["live"],
): ScanPayload {
  return {
    ...result,
    live,
    docs: result.docs.map(({ content: _content, ...doc }) => doc),
    scannedAt: scannedAt.toISOString(),
  };
}

const SHARED_ONLY_GITHUB =
  "This Forma runs on a server, not on your computer, so it opens GitHub links only. To open a folder, run Forma on your own computer.";

/** Whether a host to listen on is reachable from this machine only. */
export const isLoopback = (host: string) =>
  host === "localhost" || host === "::1" || /^127\./.test(host);

/** How many repos read at a commit stay on disk after another project is opened. */
const KEPT_COMMITS = 3;

/** Who a pinned read is: the repo, the commit and the folder in it. */
const pinnedKey = (r: ScanResult): string | null =>
  r.source.type === "github" && r.source.pinned && r.source.commit
    ? `${r.source.owner}/${r.source.repo}@${r.source.commit}/${r.source.subpath ?? ""}`.toLowerCase()
    : null;

/**
 * A pinned read already done for this link, if any: a commit never changes, so reading it again
 * would only download the same files. A short id matches the full one it starts.
 */
export function keptFor(kept: readonly ScanResult[], input: string): ScanResult | undefined {
  const ref = parseGithubUrl(input);
  if (!ref?.ref || !isCommitRef(ref.ref)) return undefined;
  const want = ref.ref.toLowerCase();
  return kept.find((r) => {
    const s = r.source;
    return (
      s.type === "github" &&
      s.pinned === true &&
      s.owner.toLowerCase() === ref.owner.toLowerCase() &&
      s.repo.toLowerCase() === ref.repo.toLowerCase() &&
      (s.subpath ?? "") === (ref.subpath ?? "") &&
      (s.commit ?? "").toLowerCase().startsWith(want)
    );
  });
}

/** Remove the GitHub clone a scan was read from. Local folders are left alone. */
async function removeClone(result: ScanResult) {
  if (result.source.type !== "github") return;
  const sub = result.source.subpath;
  const dir = sub ? result.root.slice(0, -(sub.length + 1)) : result.root;
  await rm(dir, { recursive: true, force: true });
}

/** Longest folder path or GitHub link POST /api/open accepts. */
const MAX_INPUT = 500;

/** Reads of a folder's progress under way, so pages asking at once share one scan. */
const progressReads = new Map<string, Promise<ProgressPayload | null>>();

/** The idea in a folder and how its docs read now, or null when there is none. */
async function readProgress(root: string): Promise<ProgressPayload | null> {
  const h = await readHandoffAt(root).catch(() => null);
  if (!h || "error" in h) return null;
  const read = await scan(root, { respectGitignore: true });
  return {
    root,
    check: checkDocs(h, read),
    drawn: ideaInDocs(h, read),
    answers: h.answers,
    open: openQuestions(h).length,
  };
}

/**
 * Requests that change what the server reads or sends out come from this app only: a JSON body
 * cannot be sent cross-site without a preflight this server never answers, and a foreign Origin is
 * refused outright. Answers the request and returns false when it is refused.
 */
function fromThisApp(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) {
    sendJson(res, 403, { error: "Only Forma itself can do this." });
    return false;
  }
  if (!req.headers["content-type"]?.startsWith("application/json")) {
    sendJson(res, 415, { error: "Send JSON." });
    return false;
  }
  return true;
}

/** Read a small JSON body; anything else is refused. */
async function readJson(req: IncomingMessage, limit = 4096): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("The request is too large.");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** What was sent, as the text and the records it should be: anything else counts as nothing. */
const textOf = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const recordsOf = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : [])
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
    .slice(0, max);

/** Start the forma server: scans once (if given a project), then serves the api and the web app. */
export async function serve(options: ServeOptions): Promise<RunningServer> {
  // A GitHub clone is kept while the server runs, so code can be shown; it is removed after.
  const scanOptions: ScanOptions = {
    ...options.scanOptions,
    includeContent: true,
    keepClone: true,
  };
  const webDir = options.webDir === undefined ? defaultWebDir() : options.webDir;
  // Reachable from other machines (a hosted deploy): opening a folder would show this machine's
  // files to anyone, so only GitHub links can be opened.
  const shared = !isLoopback(options.host ?? "127.0.0.1");

  // The models connected, resolved on first use. Questions and reading each have their order.
  const agentOpts = options.agent ?? {};
  const pool = createPool({
    env: agentOpts.env ?? process.env,
    probeLocal: agentOpts.probeLocal ?? true,
    ...(agentOpts.list ? { list: agentOpts.list } : {}),
  });
  const agentModel = () => pool.pick("ask");

  const agentStatus = async (): Promise<AgentStatus> => {
    const m = await agentModel();
    return {
      ready: Boolean(m.config),
      ...(m.config ? { provider: m.config.label, model: m.config.model } : {}),
      ...(m.source ? { source: m.source } : {}),
      ...(m.error ? { error: m.error } : {}),
    };
  };

  // Reading the docs with the model (decision 019): cached readings go into every scan, and new
  // docs are read in the background after it, then the model is built again.
  const readingOff =
    options.read === false ||
    /^(0|off|false|no)$/i.test((agentOpts.env ?? process.env).FORMA_READ ?? "");
  const readers = new Map<string, Reader>();
  const readerFor = (config: ReadyModel): Reader => {
    const key = modelKey(config);
    let r = readers.get(key);
    if (!r) {
      r = createReader({
        config,
        env: agentOpts.env ?? process.env,
        gate: askGate,
        onStop: (err) => pool.spend(config, err),
        ...(agentOpts.chat ? { chat: agentOpts.chat } : {}),
        ...(options.readerCache === false ? { persist: false } : {}),
      });
      readers.set(key, r);
    }
    return r;
  };
  const getReader = async (): Promise<Reader | null> => {
    if (readingOff) return null;
    const { config } = await pool.pick("read");
    return config ? readerFor(config) : null;
  };
  /** Questions being answered by the model now; the reading waits for them. */
  let asking = 0;
  const askDone: (() => void)[] = [];
  const askGate = () =>
    asking === 0 ? Promise.resolve() : new Promise<void>((go) => askDone.push(go));

  scanOptions.readings = async () => {
    if (readingOff) return null;
    // A doc any of the models has read counts, whichever reads next.
    const all = (await pool.all()).map(readerFor);
    if (!all.length) return null;
    return async (doc) => {
      for (const r of all) {
        const hit = await r.cached(doc);
        if (hit) return hit;
      }
      return null;
    };
  };

  const watching = options.watch ?? true;
  const app = options.github?.app === undefined ? githubAppFrom(process.env) : options.github.app;
  const ends = options.github?.endpoints ?? GITHUB;

  /**
   * One person's Forma (decision 033): the project they have open, its readings, its watcher and
   * the pages listening for changes, and their GitHub sign-in. On a computer there is one; on a
   * hosted Forma, one per visitor, so nobody sees what another opened.
   */
  const makeWorkspace = (first: string | null) => {
    const auth: GithubSignIn = signedOut();
    /** Scan options for this workspace: the shared ones, with its GitHub sign-in's token. */
    const optionsFor = async (signal?: AbortSignal): Promise<ScanOptions> => {
      const token = await liveToken(auth, app, ends);
      return { ...scanOptions, ...(token ? { token } : {}), ...(signal ? { signal } : {}) };
    };
    /** Read `target`, and mark it private when the sign-in reads it and GitHub says it is. */
    const read = async (target: string, signal?: AbortSignal): Promise<ScanResult> => {
      const opts = await optionsFor(signal);
      const result = await scan(target, opts);
      const src = result.source;
      if (opts.token && src.type === "github") {
        const priv = await isPrivateRepo(opts.token, src.owner, src.repo, ends);
        if (priv) src.private = true;
      }
      return result;
    };
    let input: string | null = first;
    let current: ScanResult | null = null;
    const liveFor = (result: ScanResult): ScanPayload["live"] =>
      !watching || (result.source.type === "github" && result.source.pinned)
        ? "off"
        : result.source.type === "github"
          ? "polling"
          : "watching";
    let payload: ScanPayload | null = null;
    /** The project's history, read once per version of it, when the page first asks. */
    let history: { key: string; found: Promise<History | null> } | null = null;
    /** Indexes for questions, built on the first question after each scan. */
    let queries: QueryContext | null = null;
    const queryContext = () => (queries ??= contextOf(current!));
    let rescanning: Promise<void> | null = null;
    /** Files changed while a scan was running: scan once more when it is done. */
    let stale: string | null = null;
    const clients = new Set<ServerResponse>();

    const send = (event: string, data: unknown) => {
      for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    /** The open project's reading, while it runs and after. */
    let reading: { base: ScanResult; latest: ScanResult; abort: AbortController } | null = null;
    let readingStatus: ReadingStatus | null = null;
    /** What a model said the open project's parts are (decision 029), for the project read. */
    let codeWords: { input: string | null; words: CodeWords } | null = null;
    const withReading = (p: ScanPayload): ScanPayload => {
      const words = codeWords && codeWords.input === input ? codeWords.words : null;
      const q = words ? { ...p, codeMap: applyWords(p.codeMap, words) } : p;
      return readingStatus ? { ...q, reading: readingStatus } : q;
    };

    /** Ask the model that read the docs to name the code's parts too: one request, then cached. */
    const describe = async (r: Reader, job: { abort: AbortController }) => {
      const base = current;
      if (!base || !base.codeMap.parts.length) return;
      const readme = base.docs.find(
        (d) => /(^|\/)readme\.mdx?$/i.test(d.path) && !d.path.includes("/"),
      );
      try {
        await askGate();
        const words = await describeCode({
          config: r.config,
          chat: agentOpts.chat ?? providerChat,
          map: base.codeMap,
          code: base.code,
          readme: readme?.content ?? null,
          signal: job.abort.signal,
          env: agentOpts.env ?? process.env,
          persist: options.readerCache !== false,
        });
        if (!words || job.abort.signal.aborted || current !== base) return;
        codeWords = { input, words };
        send("scan", {
          scannedAt: new Date().toISOString(),
          reason: "described",
        } satisfies ScanEvent);
      } catch {
        // The folder names stand.
      }
    };

    const startReading = async () => {
      reading?.abort.abort();
      reading = null;
      readingStatus = null;
      const base = current;
      if (!base) return;
      let r = await getReader().catch(() => null);
      if (!r || current !== base) return;
      const job = { base, latest: base, abort: new AbortController() };
      reading = job;
      const status: ReadingStatus = {
        state: "reading",
        provider: r.config.label,
        model: r.config.model,
        read: 0,
        total: 0,
        failed: 0,
      };
      readingStatus = status;
      /** Build the model again from what has been read, if this project is still the one open. */
      const apply = (readings: ReadonlyMap<string, DocReading>) => {
        if (current !== job.latest || job.abort.signal.aborted) return;
        const next = remodel(job.base, readings);
        job.latest = next;
        current = next;
        queries = null;
        payload = toPayload(next, new Date(), liveFor(next));
        send("scan", { scannedAt: payload.scannedAt, reason: "read" } satisfies ScanEvent);
      };
      const usedByScan = base.readBy?.docs ?? 0;
      let applied = usedByScan;
      let lastApply = Date.now();
      try {
        const have = new Map<string, DocReading>();
        const lookup = await scanOptions.readings!();
        for (const doc of base.docs) {
          if (doc.content === undefined) continue;
          const hit = await lookup?.({ ...doc, content: doc.content });
          if (hit) have.set(doc.path, hit);
        }
        const progress: Parameters<Reader["readAll"]>[1] = ({ readings: soFar, ...p }) => {
          delete status.error;
          Object.assign(status, p);
          send("reading", status);
          // While a long read runs, show what is read so far every half minute.
          if (soFar.size > applied && Date.now() - lastApply > 30_000) {
            applied = soFar.size;
            lastApply = Date.now();
            apply(soFar);
          }
        };
        // A model that is used up part way hands the docs left to the next one.
        const tried = new Set<Reader>();
        /** Why each model stopped: all of them are said, not only the last one's. */
        const whys = new Map<string, string[]>();
        let readings: Map<string, DocReading>;
        for (;;) {
          tried.add(r);
          readings = await r.readAll(base.docs, progress, job.abort.signal, have);
          if (job.abort.signal.aborted) return;
          if (!status.failed) break;
          if (status.error)
            whys.set(status.error, [...(whys.get(status.error) ?? []), status.model]);
          const next = await getReader();
          if (!next || tried.has(next)) break;
          for (const [path, reading] of readings) have.set(path, reading);
          r = next;
          status.provider = r.config.label;
          status.model = r.config.model;
        }
        if (job.abort.signal.aborted) return;
        if (status.failed && whys.size)
          status.error = [...whys].map(([why, models]) => `${models.join(", ")}: ${why}`).join(" ");
        status.state = status.read === 0 && status.failed > 0 ? "failed" : "done";
        if (readings.size !== applied || applied !== usedByScan) apply(readings);
        send("reading", status);
        if (status.state === "done" || !base.docs.length) await describe(r, job);
      } catch (err) {
        if (job.abort.signal.aborted) return;
        status.state = "failed";
        status.error = err instanceof Error ? err.message : String(err);
        send("reading", status);
      }
    };

    const rescan = (reason = "manual"): Promise<void> => {
      if (rescanning) {
        if (reason !== "manual") stale = reason;
        return rescanning;
      }
      const target = input;
      if (!target) return Promise.resolve();
      rescanning = read(target)
        .then(async (result) => {
          // Another project was opened while this one was being read.
          if (input !== target) return void (await removeClone(result));
          const previous = current;
          current = result;
          queries = null;
          payload = toPayload(result, new Date(), liveFor(result));
          send("scan", { scannedAt: payload.scannedAt, reason } satisfies ScanEvent);
          void startReading();
          if (previous) await removeClone(previous);
        })
        .catch((err: Error) => {
          send("scan-error", { message: err.message, reason });
          if (reason === "manual") throw err;
        })
        .finally(() => {
          rescanning = null;
          if (stale) {
            const next = stale;
            stale = null;
            void rescan(next);
          }
        });
      return rescanning;
    };

    let stopWatching: () => void = () => {};
    const startWatching = async () => {
      stopWatching();
      stopWatching = () => {};
      if (!watching || !input || !current) return;
      const token = await liveToken(auth, app, ends);
      stopWatching = await watchSource(
        input,
        () => current!,
        (reason) => void rescan(reason),
        {
          exclude: scanOptions.exclude,
          respectGitignore: scanOptions.respectGitignore,
          ...(typeof watching === "object" ? watching : {}),
          ...(token ? { token } : {}),
        },
      );
    };

    /** Repos read at a commit, kept after another project is opened so going back is instant. */
    let kept: ScanResult[] = [];
    /** Done with a project: a pinned one is kept (the oldest kept goes), anything else removed. */
    const retire = async (result: ScanResult) => {
      const key = pinnedKey(result);
      if (!key) return removeClone(result);
      kept = [result, ...kept.filter((k) => pinnedKey(k) !== key)];
      for (const old of kept.splice(KEPT_COMMITS)) await removeClone(old);
    };

    /** Opening runs one at a time; a failed open leaves the current project as it was. */
    let opening: Promise<unknown> = Promise.resolve();
    /** Opens a project for whoever is looking, unless whoever asked stopped before it was read. */
    const open = (next: string, signal: AbortSignal): Promise<ScanPayload> => {
      const run = opening.then(async () => {
        await rescanning?.catch(() => {});
        signal.throwIfAborted();
        const again = keptFor(current ? [current, ...kept] : kept, next);
        if (again) kept = kept.filter((k) => k !== again);
        const result = again ?? (await read(next, signal));
        if (signal.aborted) {
          // Read, but no longer wanted.
          await retire(result);
          signal.throwIfAborted();
        }
        const previous = current === result ? null : current;
        input = next;
        current = result;
        queries = null;
        stale = null;
        const opened = toPayload(result, new Date(), liveFor(result));
        payload = opened;
        await startWatching();
        send("scan", { scannedAt: opened.scannedAt, reason: "opened" } satisfies ScanEvent);
        void startReading();
        if (previous) await retire(previous);
        return opened;
      });
      opening = run.catch(() => {});
      return run;
    };

    /** Forget the open project: as when the sign-in it was read with is gone. */
    const closeProject = async () => {
      const was = current;
      reading?.abort.abort();
      reading = null;
      readingStatus = null;
      stopWatching();
      stopWatching = () => {};
      input = null;
      current = null;
      payload = null;
      queries = null;
      history = null;
      codeWords = null;
      send("closed", {});
      if (was) await removeClone(was);
    };
    const ready: Promise<void> = (async () => {
      if (!first) return;
      current = await read(first);
      payload = toPayload(current, new Date(), liveFor(current));
      await startWatching();
      void startReading();
    })();

    return {
      auth,
      ready,
      clients,
      open,
      rescan,
      closeProject,
      withReading,
      queryContext,
      get current() {
        return current;
      },
      get payload() {
        return payload;
      },
      /** The parts as the page names them: a model's words when it gave some (decision 029). */
      words: () => (codeWords && codeWords.input === input ? codeWords.words : null),
      history: async () => {
        const source = current!.source;
        const key = JSON.stringify(source);
        if (history?.key !== key) {
          const token = await liveToken(auth, app, ends);
          history = {
            key,
            found: readHistory(source, {
              remoteUrl: scanOptions.remoteUrl,
              ...(token ? { token } : {}),
              ...(source.type === "github" &&
                !scanOptions.remoteUrl && {
                  logins: () => loginsOf(source.owner, source.repo, source.commit!, token, ends),
                }),
            }).catch(() => null),
          };
        }
        return history.found;
      },
      async close() {
        stopWatching();
        reading?.abort.abort();
        for (const res of clients) res.end();
        clients.clear();
        await rescanning?.catch(() => {});
        if (current) await removeClone(current);
        for (const k of kept) await removeClone(k);
        kept = [];
      },
    };
  };
  type Workspace = ReturnType<typeof makeWorkspace>;

  /** On a computer: one workspace, ready before the server answers anything. */
  const only = shared ? null : makeWorkspace(options.input ?? null);
  await only?.ready;
  /** On a hosted Forma: one per visitor, each starting with the project it was started with. */
  const sessions = createSessions<Workspace>({
    start: () => makeWorkspace(options.input ?? null),
    end: (ws) => ws.close(),
    max: options.sessions?.max ?? 40,
    idleMs: options.sessions?.idleMs ?? 45 * 60_000,
  });
  const sweeping = setInterval(() => void sessions.sweep(), 5 * 60_000);
  sweeping.unref();
  /** A hosted Forma's GitHub sign-ins, kept sealed in each visitor's browser (decision 038). */
  const keep = keeper(process.env.FORMA_SECRET?.trim() || app?.clientSecret);
  const workspaceOf = async (req: IncomingMessage, res: ServerResponse): Promise<Workspace> => {
    const ws = only ?? sessions.of(req, res);
    await ws.ready.catch(() => {});
    if (!only) {
      // A workspace started after a restart or time away gets its sign-in back, renewed if due.
      keep.restore(req, ws.auth);
      if (ws.auth.token) await liveToken(ws.auth, app, ends);
      keep.save(req, res, ws.auth);
    }
    return ws;
  };

  /** Where GitHub sends people back to after they sign in. */
  const callbackUrl = (req: IncomingMessage) => {
    const base =
      options.github?.publicUrl ??
      process.env.FORMA_PUBLIC_URL ??
      `${overHttps(req) ? "https" : "http"}://${req.headers.host}`;
    return `${base.replace(/\/+$/, "")}/api/github/callback`;
  };
  const githubStatus = (ws: Workspace): GithubStatus => statusOf(ws.auth, app, ends.web);
  /** The sign-in changed: an open private project read with the old one goes. */
  const signedOutOf = async (ws: Workspace) => {
    const src = ws.current?.source;
    if (src?.type === "github" && src.private) await ws.closeProject();
  };

  const redirect = (res: ServerResponse, to: string) => {
    res.writeHead(302, { location: to, "cache-control": "no-store" });
    res.end();
  };

  /** Private repos (decision 033): signing in to GitHub, and out. */
  async function githubRoute(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
    url: URL,
  ): Promise<void> {
    const ws = await workspaceOf(req, res);
    const auth = ws.auth;
    if (pathname === "/api/github" && req.method === "GET") {
      await liveToken(auth, app, ends);
      return sendJson(res, 200, githubStatus(ws));
    }
    if (pathname === "/api/github/repos" && req.method === "GET") {
      const token = await liveToken(auth, app, ends);
      if (!token) return sendJson(res, 401, { error: "Sign in to GitHub first." });
      // Asked once a minute at most: the list changes when someone picks repos on GitHub.
      const fresh = url.searchParams.has("fresh");
      if (!fresh && auth.repos && Date.now() - auth.repos.at < 60_000) {
        return sendJson(res, 200, { repos: auth.repos.list } satisfies ReposPayload);
      }
      try {
        const list = await reposOf(token, auth.via, ends);
        auth.repos = { at: Date.now(), list };
        return sendJson(res, 200, { repos: list } satisfies ReposPayload);
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (pathname === "/api/github/token" && req.method === "POST") {
      if (!fromThisApp(req, res)) return;
      let token: string;
      try {
        const body = (await readJson(req)) as { token?: unknown };
        token = typeof body.token === "string" ? body.token.trim() : "";
      } catch {
        return sendJson(res, 400, { error: 'Send the token as JSON: {"token": "…"}.' });
      }
      if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) {
        return sendJson(res, 400, { error: "That doesn't look like a GitHub token." });
      }
      try {
        const login = await userOf(token, ends);
        if (auth.via === "app" && auth.token && app) await revoke(app, auth.token, ends);
        forget(auth);
        Object.assign(auth, { token, login, via: "token" as const });
        keep.save(req, res, auth);
        return sendJson(res, 200, githubStatus(ws));
      } catch (err) {
        return sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (pathname === "/api/github/sign-out" && req.method === "POST") {
      if (!fromThisApp(req, res)) return;
      if (auth.via === "app" && auth.token && app) await revoke(app, auth.token, ends);
      forget(auth);
      keep.save(req, res, auth);
      await signedOutOf(ws);
      return sendJson(res, 200, githubStatus(ws));
    }
    if (pathname === "/api/github/sign-in" && req.method === "GET") {
      if (!app)
        return sendJson(res, 404, { error: "This Forma has no GitHub App to sign in with." });
      auth.state = randomBytes(24).toString("base64url");
      return redirect(res, signInUrl(app, auth.state, callbackUrl(req), ends));
    }
    if (pathname === "/api/github/callback" && req.method === "GET") {
      if (!app) return redirect(res, "/#/?github=off");
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      // Back from picking repos, already signed in: nothing more to do.
      if (!code && url.searchParams.get("setup_action") && auth.token) {
        return redirect(res, "/#/?github=connected");
      }
      // A state is good for one answer: right or wrong, it is spent.
      const expected = auth.state;
      delete auth.state;
      if (!code || !state || !expected || state !== expected) {
        return redirect(res, "/#/?github=failed");
      }
      try {
        const got = await exchangeCode(app, code, callbackUrl(req), ends);
        const login = await userOf(got.token!, ends);
        forget(auth);
        Object.assign(auth, got, { login, via: "app" as const });
        keep.save(req, res, auth);
      } catch {
        return redirect(res, "/#/?github=failed");
      }
      // Signed in, but the app reads no repos yet: pick them on GitHub, then come back here.
      if ((await installationsOf(auth.token!, ends)) === 0) {
        return redirect(res, `${ends.web}/apps/${app.slug}/installations/new`);
      }
      return redirect(res, "/#/?github=connected");
    }
    return sendJson(res, 404, { error: "Unknown endpoint" });
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (!webDir) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(NOT_BUILT_PAGE);
      return;
    }
    const root = path.resolve(webDir);
    let file = path.resolve(root, "." + decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    const st = await stat(file).catch(() => null);
    // Unknown paths fall back to the app shell (client-side routing).
    if (!st || st.isDirectory()) file = path.join(root, "index.html");
    const body = await readFile(file).catch(() => null);
    if (!body) {
      res.writeHead(404).end("not found");
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": file.includes(`${path.sep}assets${path.sep}`)
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const { pathname } = url;

      if (pathname === "/api/scan" && req.method === "GET") {
        const ws = await workspaceOf(req, res);
        if (!ws.payload) {
          return sendJson(res, 404, { error: "No project is open yet.", code: "no-project" });
        }
        return sendJson(res, 200, ws.withReading(ws.payload));
      }
      if (pathname.startsWith("/api/github")) {
        return await githubRoute(req, res, pathname, url);
      }
      if (pathname === "/api/agent" && req.method === "GET") {
        return sendJson(res, 200, await agentStatus());
      }
      if (pathname === "/api/pick-folder" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        if (shared) return sendJson(res, 403, { error: SHARED_ONLY_GITHUB });
        try {
          const picker = options.pickFolder ?? pickFolder;
          return sendJson(res, 200, { path: await picker() });
        } catch (err) {
          return sendJson(res, 501, { error: err instanceof Error ? err.message : String(err) });
        }
      }
      if (pathname === "/api/info" && req.method === "GET") {
        return sendJson(res, 200, {
          hosted: shared,
          given: options.input !== undefined,
        } satisfies InfoPayload);
      }
      // The hand-off to a coding agent (decision 045). A hosted Forma can't see the visitor's
      // computer, so its lines name the published package, and it starts nothing in a folder.
      if (pathname === "/api/idea/connect" && req.method === "GET") {
        const cmd = shared ? { command: "npx", args: ["-y", PACKAGE, "mcp"] } : serverCommand();
        return sendJson(res, 200, {
          ...connectLines(cmd),
          local: cmd.command !== "npx",
          works: !shared || process.env.FORMA_PACKAGE_PUBLISHED === "1",
        } satisfies ConnectPayload);
      }
      if (pathname === "/api/idea/start" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        if (shared) return sendJson(res, 403, { error: SHARED_ONLY_GITHUB });
        let body: Record<string, unknown>;
        try {
          body = (await readJson(req, 512 * 1024)) as Record<string, unknown>;
        } catch {
          return sendJson(res, 400, { error: "Send the folder and the idea as JSON." });
        }
        let folder = typeof body?.folder === "string" ? body.folder.trim() : "";
        if (folder === "~" || folder.startsWith("~/"))
          folder = path.join(homedir(), folder.slice(1));
        if (!folder || !path.isAbsolute(folder))
          return sendJson(res, 400, { error: "Pick a folder to start it in." });
        try {
          if (!(await stat(folder)).isDirectory()) throw new Error();
        } catch {
          return sendJson(res, 400, { error: `There is no folder at ${folder}.` });
        }
        const idea = readHandoff({ ...(body.idea as object), forma: "idea", version: 1 });
        if ("error" in idea)
          return sendJson(res, 400, { error: "That isn't an idea Forma shaped." });
        if (idea.text.length > MAX_IDEA)
          return sendJson(res, 413, { error: `An idea can be up to ${MAX_IDEA} characters.` });
        if ((await readHandoffAt(folder)) && body.replace !== true)
          return sendJson(res, 409, {
            error: `There is already an idea in that folder (${HANDOFF_PATH}).`,
          });
        await writeHandoffAt(folder, makeHandoff(idea));
        const wrote = await writeAgentConfigs(folder);
        return sendJson(res, 200, {
          root: folder,
          wrote: [{ file: HANDOFF_PATH, for: "your agent", state: "written" }, ...wrote],
        } satisfies StartPayload);
      }
      // The live loop: the idea page asks after the folder while the agent writes in it.
      if (pathname === "/api/idea/progress" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        if (shared) return sendJson(res, 403, { error: SHARED_ONLY_GITHUB });
        let folder = "";
        try {
          const body = (await readJson(req)) as { folder?: unknown };
          folder = typeof body?.folder === "string" ? body.folder.trim() : "";
        } catch {
          return sendJson(res, 400, { error: "Send the folder as JSON." });
        }
        if (!folder || !path.isAbsolute(folder) || folder.length > MAX_INPUT)
          return sendJson(res, 400, { error: "Name the folder the idea was started in." });
        let reading = progressReads.get(folder);
        if (!reading) {
          reading = readProgress(folder).finally(() => progressReads.delete(folder));
          progressReads.set(folder, reading);
        }
        const got = await reading;
        if (!got)
          return sendJson(res, 404, {
            error: `There is no idea Forma can read in ${folder} now.`,
            code: "no-idea",
          });
        return sendJson(res, 200, got satisfies ProgressPayload);
      }
      if (pathname === "/api/open" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        let next = "";
        try {
          const body = (await readJson(req)) as { input?: unknown };
          next = typeof body.input === "string" ? body.input.trim() : "";
        } catch {
          return sendJson(res, 400, { error: 'Send the project as JSON: {"input": "…"}.' });
        }
        if (!next) return sendJson(res, 400, { error: "Give a folder path or a GitHub link." });
        if (shared && !parseGithubUrl(next)) {
          return sendJson(res, 403, { error: SHARED_ONLY_GITHUB });
        }
        if (next === "~" || next.startsWith("~/")) next = path.join(homedir(), next.slice(1));
        if (next.length > MAX_INPUT) {
          return sendJson(res, 413, {
            error: `Paths and links can be up to ${MAX_INPUT} characters.`,
          });
        }
        const stop = new AbortController();
        res.on("close", () => stop.abort());
        try {
          const ws = await workspaceOf(req, res);
          try {
            return sendJson(res, 200, ws.withReading(await ws.open(next, stop.signal)));
          } catch (err) {
            const said = err instanceof Error ? err.message : String(err);
            return sendJson(res, 400, {
              error: said === CANT_READ ? cantRead(next, ws.auth, shared) : said,
            });
          }
        } catch (err) {
          return sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
        }
      }
      // An idea needs no project: nothing is open yet when someone is only starting (decision 021).
      const aboutIdea = pathname === "/api/idea/ask";
      if ((pathname === "/api/idea" || aboutIdea) && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        let body: Record<string, unknown>;
        try {
          body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
        } catch {
          return sendJson(res, 400, { error: 'Send the idea as JSON: {"text": "…"}.' });
        }
        const text = textOf(body?.text, Infinity);
        const answers = recordsOf(body?.answers, MAX_ANSWERS).map((a) => ({
          ask: textOf(a.ask, MAX_ANSWER),
          answer: textOf(a.answer, MAX_ANSWER),
        }));
        if (text.split(/\s+/).length < 3) {
          return sendJson(res, 400, { error: "Say a little more: a sentence is enough." });
        }
        if (text.length > MAX_IDEA) {
          return sendJson(res, 413, {
            error: `An idea can be up to ${MAX_IDEA.toLocaleString("en")} characters.`,
          });
        }
        const question = textOf(body.question, Infinity);
        if (aboutIdea && !question) return sendJson(res, 400, { error: "Ask a question." });
        if (aboutIdea && question.length > MAX_QUESTION) {
          return sendJson(res, 413, {
            error: `Questions can be up to ${MAX_QUESTION} characters.`,
          });
        }
        const stop = new AbortController();
        res.on("close", () => stop.abort());
        const by = {
          pool,
          signal: stop.signal,
          ...(agentOpts.chat ? { chat: agentOpts.chat } : {}),
        };
        asking++;
        try {
          if (!aboutIdea)
            return sendJson(
              res,
              200,
              (await shapeIdea({ text, answers, ...by })) satisfies IdeaForm,
            );
          const item = (f: Record<string, unknown>) => ({
            name: textOf(f.name, 60),
            what: textOf(f.what, 240),
          });
          const query = {
            text,
            answers,
            question,
            features: recordsOf(body.features, 30).map(item),
            parts: recordsOf(body.parts, 20).map((p) => ({
              ...item(p),
              uses: (Array.isArray(p.uses) ? p.uses : []).slice(0, 10).map((u) => textOf(u, 60)),
            })),
            earlier: recordsOf(body.earlier, 3).map((t) => ({
              question: textOf(t.question, MAX_QUESTION),
              answer: textOf(t.answer, 900),
            })),
            files: recordsOf(body.files, 12).map((f) => ({
              path: textOf(f.path, 80),
              why: textOf(f.why, 240),
            })),
            rules: recordsOf(body.rules, 20).map((r) => ({
              file: textOf(r.file, 80),
              text: textOf(r.text, 300),
            })),
            open: recordsOf(body.open, 12).map((o) => ({
              ask: textOf(o.ask, 200),
              options: (Array.isArray(o.options) ? o.options : [])
                .slice(0, 6)
                .map((x) => textOf(x, 80)),
            })),
          };
          return sendJson(res, 200, (await askIdea({ query, ...by })) satisfies IdeaTurn);
        } catch (err) {
          if (stop.signal.aborted) return;
          if (!aboutIdea) throw err;
          return sendJson(res, 503, { error: err instanceof Error ? err.message : String(err) });
        } finally {
          if (--asking === 0) for (const go of askDone.splice(0)) go();
        }
      }
      if (!pathname.startsWith("/api/")) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405).end();
          return;
        }
        return await serveStatic(req, res, pathname);
      }
      const ws = await workspaceOf(req, res);
      const current = ws.current;
      if (pathname !== "/api/events" && !current) {
        return sendJson(res, 409, { error: "Open a project first." });
      }
      if (pathname === "/api/events" && req.method === "GET") {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          connection: "keep-alive",
        });
        res.write(`retry: 3000\n\n`);
        ws.clients.add(res);
        req.on("close", () => ws.clients.delete(res));
        return;
      }
      if (pathname === "/api/rescan" && req.method === "POST") {
        await ws.rescan();
        return sendJson(res, 200, ws.payload && ws.withReading(ws.payload));
      }
      if (pathname === "/api/ask" && req.method === "GET") {
        const q = (url.searchParams.get("q") ?? "").trim();
        if (!q) return sendJson(res, 400, { error: "Ask a question with ?q=" });
        if (q.length > MAX_QUESTION) {
          return sendJson(res, 413, {
            error: `Questions can be up to ${MAX_QUESTION} characters.`,
          });
        }
        return sendJson(res, 200, ask(ws.queryContext(), q) satisfies AskResult);
      }
      if (pathname === "/api/agent/ask" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        let question = "";
        let history: Turn[] = [];
        let screen: Screen | null = null;
        try {
          const body = (await readJson(req, 64 * 1024)) as {
            question?: unknown;
            history?: unknown;
            screen?: unknown;
          };
          screen = parseScreen(body.screen);
          question = typeof body.question === "string" ? body.question.trim() : "";
          if (Array.isArray(body.history)) {
            history = body.history
              .filter(
                (t): t is Turn => typeof t?.question === "string" && typeof t?.answer === "string",
              )
              .map((t) => ({ question: t.question.slice(0, MAX_QUESTION), answer: t.answer }));
          }
        } catch {
          return sendJson(res, 400, { error: 'Send the question as JSON: {"question": "…"}.' });
        }
        if (!question) return sendJson(res, 400, { error: "Ask a question." });
        if (question.length > MAX_QUESTION) {
          return sendJson(res, 413, {
            error: `Questions can be up to ${MAX_QUESTION} characters.`,
          });
        }
        // With no model connected, Forma's own reader answers from the docs' own words.
        const model = await agentModel();
        // One JSON event a line, sent as the agent works.
        res.writeHead(200, {
          "content-type": "application/x-ndjson; charset=utf-8",
          "cache-control": "no-store",
        });
        const stop = new AbortController();
        res.on("close", () => stop.abort());
        // The parts as the page names them: a model's words when it gave some (decision 029).
        const scanNow = { ...current!, codeMap: applyWords(current!.codeMap, ws.words()) };
        const tools = { scan: scanNow, cx: ws.queryContext(), history: () => ws.history() };
        // What the person has on screen (decision 030).
        const seen = screen ? see(screen, scanNow, tools.cx, scanNow.codeMap) : null;
        const asked = new Set(model.config ? [modelKey(model.config)] : []);
        const events = model.config
          ? runAgent({
              question,
              history,
              tools,
              ...(seen ? { screen: screenBrief(seen, scanNow, tools.cx) } : {}),
              config: model.config,
              ...(options.agent?.chat ? { chat: options.agent.chat } : {}),
              signal: stop.signal,
              next: async (config, err) => {
                // Out for a while, out for a minute, or only fumbling this question.
                const { status, retryAfter } = err;
                if (lastsLong(err)) pool.spend(config, err);
                else if (status === 429) pool.rest(config, (retryAfter ?? 30) * 1000);
                const { config: other } = await pool.pick("ask", asked);
                if (!other || asked.has(modelKey(other))) return null;
                asked.add(modelKey(other));
                return other;
              },
            })
          : localAnswer(tools, question, seen);
        // While a model answers, the docs' reading waits: both share the provider's limits.
        if (model.config) asking++;
        try {
          for await (const event of events) {
            if (stop.signal.aborted) break;
            // No model could answer: Forma's own reader does, from the docs' words.
            if (event.type === "error" && model.config) {
              const label = `${event.message} Answering from the docs' own words instead`;
              res.write(JSON.stringify({ type: "step", tool: "switch", label }) + "\n");
              for await (const own of localAnswer(tools, question, seen))
                res.write(JSON.stringify(own) + "\n");
              break;
            }
            res.write(JSON.stringify(event) + "\n");
          }
        } finally {
          if (model.config && --asking === 0) for (const go of askDone.splice(0)) go();
        }
        res.end();
        return;
      }
      if (pathname === "/api/history" && req.method === "GET") {
        // Read once per version of the project, when the page first asks.
        return sendJson(res, 200, { history: await ws.history() } satisfies HistoryPayload);
      }
      if (pathname === "/api/questions" && req.method === "GET") {
        return sendJson(res, 200, {
          questions: suggest(ws.queryContext()),
        } satisfies QuestionsPayload);
      }
      if (pathname === "/api/doc" && req.method === "GET") {
        const docPath = url.searchParams.get("path");
        const doc = current!.docs.find((d) => d.path === docPath);
        if (!doc) return sendJson(res, 404, { error: `No doc at ${docPath}` });
        const { content = "", ...rest } = doc;
        return sendJson(res, 200, { doc: rest, content } satisfies DocPayload);
      }
      if (pathname === "/api/file" && req.method === "GET") {
        const filePath = url.searchParams.get("path") ?? "";
        // Only files the scan saw: nothing ignored, nothing outside the root.
        if (!current!.code.paths.includes(filePath)) {
          return sendJson(res, 404, { error: `No file at ${filePath}` });
        }
        const abs = path.join(current!.root, filePath);
        const st = await stat(abs).catch(() => null);
        if (!st) return sendJson(res, 404, { error: `${filePath} is no longer on disk.` });
        if (st.size > MAX_FILE_BYTES) {
          return sendJson(res, 413, { error: `${filePath} is too large to show.` });
        }
        const content = await readFile(abs, "utf8");
        return sendJson(res, 200, { path: filePath, content } satisfies FilePayload);
      }
      return sendJson(res, 404, { error: "Unknown endpoint" });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  const host = options.host ?? "127.0.0.1";
  const listen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.off("error", reject);
        resolve();
      });
    });

  // Try the requested port, then the next few if it is taken.
  const first = options.port ?? 4321;
  for (let port = first; ; port++) {
    try {
      await listen(port);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EADDRINUSE" || first === 0 || port - first >= 20) throw err;
    }
  }

  const { port } = server.address() as AddressInfo;
  return {
    server,
    url: `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`,
    close: async () => {
      clearInterval(sweeping);
      // Pages listening for changes end first, or the server would wait on them.
      for (const ws of only ? [only] : sessions.all()) {
        for (const res of ws.clients) res.end();
        ws.clients.clear();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await only?.close();
      await sessions.clear();
    },
  };
}
