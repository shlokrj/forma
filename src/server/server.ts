import { existsSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scan, type ScanOptions, type ScanResult, type ScannedDoc } from "../scan.js";

/** What the web app receives from GET /api/scan. Doc text is fetched separately. */
export interface ScanPayload extends Omit<ScanResult, "docs" | "code"> {
  docs: Omit<ScannedDoc, "content">[];
  scannedAt: string;
}

export interface DocPayload {
  doc: Omit<ScannedDoc, "content">;
  content: string;
}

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

function toPayload({ code: _code, ...result }: ScanResult, scannedAt: Date): ScanPayload {
  return {
    ...result,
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
  let payload = toPayload(current, new Date());
  let rescanning: Promise<void> | null = null;

  const rescan = () => {
    rescanning ??= scan(options.input, scanOptions)
      .then(async (result) => {
        const previous = current;
        current = result;
        payload = toPayload(result, new Date());
        await removeClone(previous);
      })
      .finally(() => {
        rescanning = null;
      });
    return rescanning;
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
        return sendJson(res, 200, payload);
      }
      if (pathname === "/api/rescan" && req.method === "POST") {
        await rescan();
        return sendJson(res, 200, payload);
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
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await removeClone(current);
    },
  };
}
