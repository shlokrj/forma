import { existsSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAgent, type ChatFn, type Turn } from "../agent/agent.js";
import { localAnswer } from "../agent/local.js";
import {
  configFrom,
  defaultConfigPath,
  listModels,
  pickModel,
  PROVIDERS,
  readSaved,
  resolveConfig,
  writeSaved,
  type ConfigSource,
  type ModelConfig,
  type ProviderId,
  type SavedConfig,
} from "../agent/provider.js";
import { ask, contextOf, suggest, type AskResult, type QueryContext } from "../query/index.js";
import { scan, type ScanOptions, type ScanResult, type ScannedDoc } from "../scan.js";
import { pickFolder } from "./pickFolder.js";
import { watchSource, type WatchOptions } from "./watch.js";

/** What the web app receives from GET /api/scan. Doc text is fetched separately. */
export interface ScanPayload extends Omit<ScanResult, "docs" | "code"> {
  docs: Omit<ScannedDoc, "content">[];
  scannedAt: string;
  /** How the server notices changes: a watched folder, a polled GitHub branch, or not at all. */
  live: "watching" | "polling" | "off";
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

export type { AskResult };
export type { AgentEvent } from "../agent/agent.js";

/** GET /api/agent: whether questions can go to a language model, and which. */
export interface AgentStatus {
  ready: boolean;
  provider?: string;
  model?: string;
  source?: ConfigSource;
  /** Why it is not ready, when a provider is set up but does not answer. */
  error?: string;
  providers: { id: ProviderId; label: string; keyUrl?: string; note: string; needsKey: boolean }[];
}

/** Questions longer than this are refused. */
const MAX_QUESTION = 500;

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
    /** File a key saved from the page is kept in; null to keep it in memory only. */
    configPath?: string | null;
    env?: Record<string, string | undefined>;
    /** Look for Ollama on this computer. Default true. */
    probeLocal?: boolean;
    chat?: ChatFn;
  };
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

/** Remove the GitHub clone a scan was read from. Local folders are left alone. */
async function removeClone(result: ScanResult) {
  if (result.source.type !== "github") return;
  const sub = result.source.subpath;
  const dir = sub ? result.root.slice(0, -(sub.length + 1)) : result.root;
  await rm(dir, { recursive: true, force: true });
}

/** Longest folder path or GitHub link POST /api/open accepts. */
const MAX_INPUT = 500;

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

/** Start the forma server: scans once (if given a project), then serves the api and the web app. */
export async function serve(options: ServeOptions): Promise<RunningServer> {
  // A GitHub clone is kept while the server runs, so code can be shown; it is removed after.
  const scanOptions: ScanOptions = {
    ...options.scanOptions,
    includeContent: true,
    keepClone: true,
  };
  const webDir = options.webDir === undefined ? defaultWebDir() : options.webDir;

  let input: string | null = options.input ?? null;
  let current: ScanResult | null = input ? await scan(input, scanOptions) : null;
  const watching = options.watch ?? true;
  const liveFor = (result: ScanResult): ScanPayload["live"] =>
    !watching ? "off" : result.source.type === "github" ? "polling" : "watching";
  let payload: ScanPayload | null = current
    ? toPayload(current, new Date(), liveFor(current))
    : null;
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

  const rescan = (reason = "manual"): Promise<void> => {
    if (rescanning) {
      if (reason !== "manual") stale = reason;
      return rescanning;
    }
    const target = input;
    if (!target) return Promise.resolve();
    rescanning = scan(target, scanOptions)
      .then(async (result) => {
        // Another project was opened while this one was being read.
        if (input !== target) return void (await removeClone(result));
        const previous = current;
        current = result;
        queries = null;
        payload = toPayload(result, new Date(), liveFor(result));
        send("scan", { scannedAt: payload.scannedAt, reason } satisfies ScanEvent);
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
    stopWatching = await watchSource(
      input,
      () => current!,
      (reason) => void rescan(reason),
      {
        exclude: scanOptions.exclude,
        respectGitignore: scanOptions.respectGitignore,
        ...(typeof watching === "object" ? watching : {}),
      },
    );
  };
  await startWatching();

  /** Opening runs one at a time; a failed open leaves the current project as it was. */
  let opening: Promise<unknown> = Promise.resolve();
  const open = (next: string): Promise<ScanPayload> => {
    const run = opening.then(async () => {
      await rescanning?.catch(() => {});
      const result = await scan(next, scanOptions);
      const previous = current;
      input = next;
      current = result;
      queries = null;
      stale = null;
      const opened = toPayload(result, new Date(), liveFor(result));
      payload = opened;
      await startWatching();
      send("scan", { scannedAt: opened.scannedAt, reason: "opened" } satisfies ScanEvent);
      if (previous) await removeClone(previous);
      return opened;
    });
    opening = run.catch(() => {});
    return run;
  };

  // The agent's model: resolved on first use, again after setup. Model lists are asked for once.
  const agentOpts = options.agent ?? {};
  const configPath =
    agentOpts.configPath === undefined ? defaultConfigPath() : agentOpts.configPath;
  let saved: SavedConfig | null | undefined;
  let resolved: Promise<{
    config: (ModelConfig & { model: string }) | null;
    source?: ConfigSource;
    error?: string;
  }> | null = null;

  const withModel = async (cfg: ModelConfig): Promise<ModelConfig & { model: string }> => {
    if (cfg.model) return { ...cfg, model: cfg.model };
    const models = await listModels(cfg);
    const model = pickModel(cfg.provider, models);
    if (!model) throw new Error(`${cfg.label} offers no model that can answer questions.`);
    return { ...cfg, model };
  };

  const agentModel = () =>
    (resolved ??= (async () => {
      if (saved === undefined) saved = await readSaved(configPath);
      const found = await resolveConfig({
        saved,
        env: agentOpts.env ?? process.env,
        probeLocal: agentOpts.probeLocal ?? true,
      });
      if (!found) return { config: null };
      try {
        return { config: await withModel(found.config), source: found.source };
      } catch (err) {
        // Try again next time: the provider may be back, or the key fixed.
        resolved = null;
        return {
          config: null,
          source: found.source,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })());

  const agentStatus = async (): Promise<AgentStatus> => {
    const m = await agentModel();
    return {
      ready: Boolean(m.config),
      ...(m.config ? { provider: m.config.label, model: m.config.model } : {}),
      ...(m.source ? { source: m.source } : {}),
      ...(m.error ? { error: m.error } : {}),
      providers: Object.values(PROVIDERS).map((p) => ({
        id: p.id,
        label: p.label,
        ...(p.keyUrl ? { keyUrl: p.keyUrl } : {}),
        note: p.note,
        needsKey: Boolean(p.env),
      })),
    };
  };

  /** Check a provider answers with this key before keeping it. `provider: null` forgets it. */
  const setUpAgent = async (body: {
    provider?: unknown;
    apiKey?: unknown;
    model?: unknown;
    baseUrl?: unknown;
  }) => {
    const text = (v: unknown, max: number) =>
      typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
    if (body.provider === null) {
      saved = null;
      if (configPath) await writeSaved(configPath, null);
      resolved = null;
      return;
    }
    const provider = text(body.provider, 20) as ProviderId | undefined;
    if (!provider || !(provider in PROVIDERS)) throw new Error("Pick a provider.");
    const apiKey = text(body.apiKey, 400);
    const model = text(body.model, 200);
    const next: SavedConfig = {
      provider,
      ...(apiKey ? { apiKey } : {}),
      ...(model ? { model } : {}),
    };
    const cfg = configFrom(next);
    if (!cfg)
      throw new Error(`${PROVIDERS[provider as keyof typeof PROVIDERS].label} needs a key.`);
    const ready = await withModel(cfg).catch((err: Error) => {
      throw new Error(
        provider === "ollama" && /fetch failed|ECONNREFUSED/.test(err.message)
          ? "Ollama isn't running. Install it from ollama.com, run `ollama pull qwen3`, then try again."
          : err.message,
      );
    });
    saved = next;
    if (configPath) await writeSaved(configPath, next);
    resolved = Promise.resolve({ config: ready, source: "saved" as const });
  };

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
        if (!payload) {
          return sendJson(res, 404, { error: "No project is open yet.", code: "no-project" });
        }
        return sendJson(res, 200, payload);
      }
      if (pathname === "/api/agent" && req.method === "GET") {
        return sendJson(res, 200, await agentStatus());
      }
      if (pathname === "/api/agent/setup" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        let body: { provider?: unknown; apiKey?: unknown; model?: unknown; baseUrl?: unknown };
        try {
          body = (await readJson(req)) as typeof body;
        } catch {
          return sendJson(res, 400, { error: "Send the provider as JSON." });
        }
        try {
          await setUpAgent(body);
        } catch (err) {
          return sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
        }
        return sendJson(res, 200, await agentStatus());
      }
      if (pathname === "/api/pick-folder" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        try {
          const picker = options.pickFolder ?? pickFolder;
          return sendJson(res, 200, { path: await picker() });
        } catch (err) {
          return sendJson(res, 501, { error: err instanceof Error ? err.message : String(err) });
        }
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
        if (next === "~" || next.startsWith("~/")) next = path.join(homedir(), next.slice(1));
        if (next.length > MAX_INPUT) {
          return sendJson(res, 413, {
            error: `Paths and links can be up to ${MAX_INPUT} characters.`,
          });
        }
        try {
          return sendJson(res, 200, await open(next));
        } catch (err) {
          return sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
        }
      }
      if (pathname.startsWith("/api/") && pathname !== "/api/events" && !current) {
        return sendJson(res, 409, { error: "Open a project first." });
      }
      if (pathname === "/api/events" && req.method === "GET") {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          connection: "keep-alive",
        });
        res.write(`retry: 3000\n\n`);
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return;
      }
      if (pathname === "/api/rescan" && req.method === "POST") {
        await rescan();
        return sendJson(res, 200, payload);
      }
      if (pathname === "/api/ask" && req.method === "GET") {
        const q = (url.searchParams.get("q") ?? "").trim();
        if (!q) return sendJson(res, 400, { error: "Ask a question with ?q=" });
        if (q.length > MAX_QUESTION) {
          return sendJson(res, 413, {
            error: `Questions can be up to ${MAX_QUESTION} characters.`,
          });
        }
        return sendJson(res, 200, ask(queryContext(), q) satisfies AskResult);
      }
      if (pathname === "/api/agent/ask" && req.method === "POST") {
        if (!fromThisApp(req, res)) return;
        let question = "";
        let history: Turn[] = [];
        try {
          const body = (await readJson(req, 64 * 1024)) as {
            question?: unknown;
            history?: unknown;
          };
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
        const tools = { scan: current!, cx: queryContext() };
        const events = model.config
          ? runAgent({
              question,
              history,
              tools,
              config: model.config,
              ...(options.agent?.chat ? { chat: options.agent.chat } : {}),
              signal: stop.signal,
            })
          : localAnswer(tools, question);
        for await (const event of events) {
          if (stop.signal.aborted) break;
          res.write(JSON.stringify(event) + "\n");
        }
        res.end();
        return;
      }
      if (pathname === "/api/questions" && req.method === "GET") {
        return sendJson(res, 200, {
          questions: suggest(queryContext()),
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
      if (pathname.startsWith("/api/")) return sendJson(res, 404, { error: "Unknown endpoint" });
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405).end();
        return;
      }
      await serveStatic(req, res, pathname);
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
      stopWatching();
      for (const res of clients) res.end();
      clients.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rescanning?.catch(() => {});
      if (current) await removeClone(current);
    },
  };
}
