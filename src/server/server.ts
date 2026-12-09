import { existsSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ask, contextOf, suggest, type AskResult, type QueryContext } from "../query/index.js";
import { scan, type ScanOptions, type ScanResult, type ScannedDoc } from "../scan.js";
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
  input: string;
  scanOptions?: ScanOptions;
  /** Folder with the built web app. Defaults to the bundled `dist/web`. */
  webDir?: string | null;
  port?: number;
  /** Interface to bind. Defaults to loopback so docs are never exposed on the network. */
  host?: string;
  /** Scan again when files change (or a GitHub branch gets a commit). Default true. */
  watch?: boolean | WatchOptions;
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

/** Start the forma server: scans once, then serves the api and the web app. */
export async function serve(options: ServeOptions): Promise<RunningServer> {
  // A GitHub clone is kept while the server runs, so code can be shown; it is removed after.
  const scanOptions: ScanOptions = {
    ...options.scanOptions,
    includeContent: true,
    keepClone: true,
  };
  const webDir = options.webDir === undefined ? defaultWebDir() : options.webDir;

  let current = await scan(options.input, scanOptions);
  const watching = options.watch ?? true;
  const live: ScanPayload["live"] = !watching
    ? "off"
    : current.source.type === "github"
      ? "polling"
      : "watching";
  let payload = toPayload(current, new Date(), live);
  /** Indexes for questions, built on the first question after each scan. */
  let queries: QueryContext | null = null;
  const queryContext = () => (queries ??= contextOf(current));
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
    rescanning = scan(options.input, scanOptions)
      .then(async (result) => {
        const previous = current;
        current = result;
        queries = null;
        payload = toPayload(result, new Date(), live);
        send("scan", { scannedAt: payload.scannedAt, reason } satisfies ScanEvent);
        await removeClone(previous);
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

  const stopWatching = watching
    ? await watchSource(
        options.input,
        () => current,
        (reason) => void rescan(reason),
        {
          exclude: scanOptions.exclude,
          respectGitignore: scanOptions.respectGitignore,
          ...(typeof watching === "object" ? watching : {}),
        },
      )
    : () => {};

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
        return sendJson(res, 200, payload);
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
      if (pathname === "/api/questions" && req.method === "GET") {
        return sendJson(res, 200, {
          questions: suggest(queryContext()),
        } satisfies QuestionsPayload);
      }
      if (pathname === "/api/doc" && req.method === "GET") {
        const docPath = url.searchParams.get("path");
        const doc = current.docs.find((d) => d.path === docPath);
        if (!doc) return sendJson(res, 404, { error: `No doc at ${docPath}` });
        const { content = "", ...rest } = doc;
        return sendJson(res, 200, { doc: rest, content } satisfies DocPayload);
      }
      if (pathname === "/api/file" && req.method === "GET") {
        const filePath = url.searchParams.get("path") ?? "";
        // Only files the scan saw: nothing ignored, nothing outside the root.
        if (!current.code.paths.includes(filePath)) {
          return sendJson(res, 404, { error: `No file at ${filePath}` });
        }
        const abs = path.join(current.root, filePath);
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
      await removeClone(current);
    },
  };
}
