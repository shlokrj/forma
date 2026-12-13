import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Who is asking, on a hosted Forma (decision 033): a random id in a cookie only this server can
 * read, so each visitor has their own open project and their own GitHub sign-in. Nothing in it
 * names anyone; it is forgotten when they have been away a while, or when the server restarts.
 */
export const SESSION_COOKIE = "forma_session";

export interface SessionStore<T> {
  /** The session this request belongs to, started (and its cookie set) if it has none. */
  of(req: IncomingMessage, res: ServerResponse): T;
  /** Every session open now. */
  all(): T[];
  /** End every session. */
  clear(): Promise<void>;
  size(): number;
}

/** Cookie values by name, from a request's Cookie header. */
export function cookiesOf(req: IncomingMessage): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    out.set(part.slice(0, at).trim(), decodeURIComponent(part.slice(at + 1).trim()));
  }
  return out;
}

/** Whether the request reached this server over https, directly or through a proxy in front. */
export const overHttps = (req: IncomingMessage) =>
  (req.headers["x-forwarded-proto"] ?? "").toString().split(",")[0]?.trim() === "https" ||
  Boolean((req.socket as { encrypted?: boolean }).encrypted);

/** A cookie only this server reads: not from scripts, not sent cross-site, https-only on https. */
export function setCookie(
  req: IncomingMessage,
  res: ServerResponse,
  name: string,
  value: string,
  maxAgeSeconds?: number,
) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    ...(overHttps(req) ? ["Secure"] : []),
    ...(maxAgeSeconds !== undefined ? [`Max-Age=${maxAgeSeconds}`] : []),
  ];
  const prev = res.getHeader("set-cookie");
  const list = Array.isArray(prev) ? prev : prev ? [String(prev)] : [];
  res.setHeader("set-cookie", [...list, parts.join("; ")]);
}

const ID = /^[A-Za-z0-9_-]{43}$/;

export function createSessions<T>(options: {
  start: () => T;
  end: (session: T) => Promise<void> | void;
  /** Most sessions held at once: past this, the one away longest ends. */
  max: number;
  /** A session nobody has used for this long ends. */
  idleMs: number;
  now?: () => number;
}): SessionStore<T> & { sweep(): Promise<void> } {
  const now = options.now ?? Date.now;
  const held = new Map<string, { session: T; seen: number }>();
  const end = (id: string) => {
    const s = held.get(id);
    if (!s) return;
    held.delete(id);
    void Promise.resolve(options.end(s.session)).catch(() => {});
  };
  const store = {
    of(req: IncomingMessage, res: ServerResponse): T {
      const id = cookiesOf(req).get(SESSION_COOKIE);
      const found = id && ID.test(id) ? held.get(id) : undefined;
      if (found) {
        found.seen = now();
        // Most recently used last, so the first is the one away longest.
        held.delete(id!);
        held.set(id!, found);
        return found.session;
      }
      while (held.size >= options.max) end(held.keys().next().value!);
      const fresh = randomBytes(32).toString("base64url");
      const entry = { session: options.start(), seen: now() };
      held.set(fresh, entry);
      setCookie(req, res, SESSION_COOKIE, fresh);
      return entry.session;
    },
    all: () => [...held.values()].map((s) => s.session),
    size: () => held.size,
    async sweep() {
      const cutoff = now() - options.idleMs;
      for (const [id, s] of held) if (s.seen < cutoff) end(id);
    },
    async clear() {
      const all = [...held.values()];
      held.clear();
      for (const s of all) await Promise.resolve(options.end(s.session)).catch(() => {});
    },
  };
  return store;
}
