import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { GithubSignIn } from "./githubAuth.js";
import { cookiesOf, setCookie } from "./sessions.js";

/**
 * A GitHub sign-in that outlives the server's memory (decision 038). A hosted Forma forgets a
 * workspace after 45 minutes away, and forgets them all when it restarts (on a free host, after a
 * quarter of an hour asleep). The sign-in went with them while the page still showed the name.
 * Now it is also kept in the visitor's browser, sealed: AES-256-GCM with a key only the server
 * has, in an HttpOnly cookie scripts can't read, sent only to this site. The page still never
 * sees the token, and the cookie can't be read or changed without the key.
 */
export const KEEP_COOKIE = "forma_github";
/** How long a kept sign-in lasts without being used. */
const KEEP_SECONDS = 30 * 24 * 60 * 60;

interface Kept {
  t: string;
  l: string;
  v: "app" | "token";
  r?: string;
  e?: number;
}

export interface Keeper {
  /** Puts a kept sign-in back, if the workspace has none and the cookie holds one. */
  restore(req: IncomingMessage, auth: GithubSignIn): void;
  /** Keeps the sign-in as it is now, or forgets the kept one if it has ended. */
  save(req: IncomingMessage, res: ServerResponse, auth: GithubSignIn): void;
}

/**
 * `secret` is the server's own: `FORMA_SECRET`, else the GitHub App's client secret. Without
 * either, a key made at start keeps the sign-in until the server restarts.
 */
export function keeper(secret: string | undefined): Keeper {
  const key = secret
    ? createHash("sha256").update(`forma github sign-in\0${secret}`).digest()
    : randomBytes(32);

  const seal = (k: Kept): string => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([c.update(JSON.stringify(k), "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
  };
  const open = (sealed: string): Kept | null => {
    try {
      const raw = Buffer.from(sealed, "base64url");
      if (raw.length < 29) return null;
      const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      const k = JSON.parse(
        Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"),
      ) as Partial<Kept>;
      if (typeof k.t !== "string" || typeof k.l !== "string") return null;
      if (k.v !== "app" && k.v !== "token") return null;
      return k as Kept;
    } catch {
      return null;
    }
  };
  const of = (auth: GithubSignIn): Kept | null =>
    auth.token && auth.login && auth.via
      ? {
          t: auth.token,
          l: auth.login,
          v: auth.via,
          ...(auth.refresh ? { r: auth.refresh } : {}),
          ...(auth.expiresAt ? { e: auth.expiresAt } : {}),
        }
      : null;
  const same = (a: Kept | null, b: Kept | null) =>
    a?.t === b?.t && a?.r === b?.r && a?.e === b?.e && a?.l === b?.l && a?.v === b?.v;

  return {
    restore(req, auth) {
      if (auth.token) return;
      const sealed = cookiesOf(req).get(KEEP_COOKIE);
      const k = sealed ? open(sealed) : null;
      if (!k) return;
      Object.assign(auth, {
        token: k.t,
        login: k.l,
        via: k.v,
        ...(k.r ? { refresh: k.r } : {}),
        ...(k.e ? { expiresAt: k.e } : {}),
      });
    },
    save(req, res, auth) {
      const sealed = cookiesOf(req).get(KEEP_COOKIE);
      const now = of(auth);
      if (!now) {
        if (sealed) setCookie(req, res, KEEP_COOKIE, "", 0);
        return;
      }
      if (sealed && same(open(sealed), now)) return;
      setCookie(req, res, KEEP_COOKIE, seal(now), KEEP_SECONDS);
    },
  };
}
