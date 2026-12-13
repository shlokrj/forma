/**
 * Private repos (decision 033): a visitor's GitHub sign-in. Either through Forma's GitHub App,
 * read-only and for just the repos they pick, or a token they make themselves. The token is held
 * in this server's memory for their session only: never written down, logged or sent to the page.
 */
import { parseGithubUrl } from "../ingest/github.js";

/** A GitHub App's details, from the environment; null when this Forma has none. */
export interface GithubApp {
  clientId: string;
  clientSecret: string;
  /** The app's name in its github.com/apps/<slug> address, to pick the repos it can read. */
  slug: string;
}

export interface GithubEndpoints {
  /** https://api.github.com, or a stand-in in tests. */
  api: string;
  /** https://github.com, where people sign in. */
  web: string;
}

export const GITHUB: GithubEndpoints = { api: "https://api.github.com", web: "https://github.com" };

export function githubAppFrom(env: NodeJS.ProcessEnv): GithubApp | null {
  const clientId = env.FORMA_GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.FORMA_GITHUB_CLIENT_SECRET?.trim();
  const slug = env.FORMA_GITHUB_APP?.trim();
  return clientId && clientSecret && slug ? { clientId, clientSecret, slug } : null;
}

/** One visitor's sign-in. */
export interface GithubSignIn {
  token: string | null;
  login: string | null;
  /** How it was made: through the app, or a token pasted in. */
  via: "app" | "token" | null;
  /** When an app token stops working, and what renews it. */
  expiresAt?: number;
  refresh?: string;
  /** The state sent to GitHub with a sign-in, to know the answer is to it. */
  state?: string;
  /** The repos it could read when last asked. */
  repos?: { at: number; list: GithubRepo[] };
}

export const signedOut = (): GithubSignIn => ({ token: null, login: null, via: null });

/** Forget everything about a sign-in, in place: token, renewal, state and the repos it saw. */
export function forget(s: GithubSignIn) {
  delete s.expiresAt;
  delete s.refresh;
  delete s.state;
  delete s.repos;
  Object.assign(s, signedOut());
}

/** What the page is told: never the token. */
export interface GithubStatus {
  connected: boolean;
  login: string | null;
  via: "app" | "token" | null;
  /** This Forma has a GitHub App to sign in through. */
  app: boolean;
  /** Where to pick which repos the app can read. */
  manage?: string;
}

export function statusOf(s: GithubSignIn, app: GithubApp | null, web = GITHUB.web): GithubStatus {
  return {
    connected: Boolean(s.token),
    login: s.login,
    via: s.via,
    app: Boolean(app),
    ...(app && s.via === "app" ? { manage: `${web}/apps/${app.slug}/installations/new` } : {}),
  };
}

const headers = (token: string) => ({
  accept: "application/vnd.github+json",
  authorization: `Bearer ${token}`,
  "user-agent": "forma",
  "x-github-api-version": "2022-11-28",
});

/** Who a token belongs to, or an error that says plainly what is wrong with it. */
export async function userOf(token: string, ends = GITHUB): Promise<string> {
  const res = await fetch(`${ends.api}/user`, {
    headers: headers(token),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 401)
    throw new Error("GitHub doesn't accept that token. Check it and try again.");
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again in a moment.`);
  const body = (await res.json()) as { login?: unknown };
  if (typeof body.login !== "string") throw new Error("GitHub didn't say whose token it is.");
  return body.login;
}

/** Whether GitHub says this repo is private. Null when it can't say (rate limits, no access). */
export async function isPrivateRepo(
  token: string,
  owner: string,
  repo: string,
  ends = GITHUB,
): Promise<boolean | null> {
  try {
    const res = await fetch(
      `${ends.api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      { headers: headers(token), signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { private?: unknown };
    return typeof body.private === "boolean" ? body.private : null;
  } catch {
    return null;
  }
}

/** Where to send someone to sign in through the app. */
export function signInUrl(app: GithubApp, state: string, callback: string, ends = GITHUB): string {
  const q = new URLSearchParams({ client_id: app.clientId, state, redirect_uri: callback });
  return `${ends.web}/login/oauth/authorize?${q}`;
}

interface TokenAnswer {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

async function tokenCall(
  app: GithubApp,
  params: Record<string, string>,
  ends: GithubEndpoints,
): Promise<Pick<GithubSignIn, "token" | "refresh" | "expiresAt">> {
  const res = await fetch(`${ends.web}/login/oauth/access_token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, ...params }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as TokenAnswer;
  if (!res.ok || !body.access_token)
    throw new Error(body.error_description ?? "GitHub didn't finish signing you in. Try again.");
  return {
    token: body.access_token,
    ...(body.refresh_token ? { refresh: body.refresh_token } : {}),
    ...(body.expires_in ? { expiresAt: Date.now() + body.expires_in * 1000 } : {}),
  };
}

/** The code GitHub sent back, made into a token. */
export const exchangeCode = (app: GithubApp, code: string, callback: string, ends = GITHUB) =>
  tokenCall(app, { code, redirect_uri: callback }, ends);

/**
 * The sign-in's token, renewed first if it has run out (an app's tokens last eight hours). A
 * sign-in that can't be renewed is ended, and null is returned.
 */
export async function liveToken(
  s: GithubSignIn,
  app: GithubApp | null,
  ends = GITHUB,
): Promise<string | null> {
  if (!s.token) return null;
  if (!s.expiresAt || Date.now() < s.expiresAt - 60_000) return s.token;
  if (!app || !s.refresh) {
    forget(s);
    return null;
  }
  try {
    const next = await tokenCall(
      app,
      { grant_type: "refresh_token", refresh_token: s.refresh },
      ends,
    );
    Object.assign(s, next);
    return s.token;
  } catch {
    forget(s);
    return null;
  }
}

/** How many of the app's installations this sign-in can see: none means no repos picked yet. */
export async function installationsOf(token: string, ends = GITHUB): Promise<number | null> {
  try {
    const res = await fetch(`${ends.api}/user/installations?per_page=1`, {
      headers: headers(token),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { total_count?: unknown };
    return typeof body.total_count === "number" ? body.total_count : null;
  } catch {
    return null;
  }
}

/** Tell GitHub an app token is no longer wanted, so it stops working at once. Best effort. */
export async function revoke(app: GithubApp, token: string, ends = GITHUB): Promise<void> {
  const basic = Buffer.from(`${app.clientId}:${app.clientSecret}`).toString("base64");
  await fetch(`${ends.api}/applications/${app.clientId}/token`, {
    method: "DELETE",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Basic ${basic}`,
      "content-type": "application/json",
      "user-agent": "forma",
    },
    body: JSON.stringify({ access_token: token }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

/** One repo the sign-in can read, as the page lists it. */
export interface GithubRepo {
  /** owner/name */
  name: string;
  private: boolean;
  description: string | null;
  /** When it last had a push, to list the ones in use first. */
  pushedAt: string | null;
  url: string;
}

/** The most repos listed: enough for anyone's own work, without paging through an org. */
const MAX_REPOS = 300;

/**
 * The repos this sign-in can read, the most recently pushed first. An app's sign-in sees the repos
 * it was given in each installation; a token, the ones it was made for.
 */
export async function reposOf(
  token: string,
  via: GithubSignIn["via"],
  ends = GITHUB,
): Promise<GithubRepo[]> {
  const get = async (url: string) => {
    const res = await fetch(url, { headers: headers(token), signal: AbortSignal.timeout(15_000) });
    if (res.status === 401) throw new Error("GitHub signed you out. Sign in again.");
    if (!res.ok) throw new Error(`GitHub answered ${res.status} when asked for your repos.`);
    return res.json() as Promise<unknown>;
  };
  type Raw = {
    full_name?: string;
    private?: boolean;
    description?: string | null;
    pushed_at?: string | null;
    html_url?: string;
  };
  const raw: Raw[] = [];
  if (via === "app") {
    const inst = (await get(`${ends.api}/user/installations?per_page=100`)) as {
      installations?: { id: number }[];
    };
    for (const { id } of inst.installations ?? []) {
      for (let page = 1; raw.length < MAX_REPOS; page++) {
        const got = (await get(
          `${ends.api}/user/installations/${id}/repositories?per_page=100&page=${page}`,
        )) as { repositories?: Raw[] };
        const list = got.repositories ?? [];
        raw.push(...list);
        if (list.length < 100) break;
      }
    }
  } else {
    for (let page = 1; raw.length < MAX_REPOS; page++) {
      const list = (await get(
        `${ends.api}/user/repos?per_page=100&sort=pushed&page=${page}`,
      )) as Raw[];
      raw.push(...list);
      if (list.length < 100) break;
    }
  }
  const seen = new Set<string>();
  return raw
    .filter(
      (r) => typeof r.full_name === "string" && !seen.has(r.full_name) && seen.add(r.full_name),
    )
    .map((r) => ({
      name: r.full_name!,
      private: Boolean(r.private),
      description: r.description ?? null,
      pushedAt: r.pushed_at ?? null,
      url: r.html_url ?? `https://github.com/${r.full_name}`,
    }))
    .sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""))
    .slice(0, MAX_REPOS);
}

/**
 * GitHub usernames by commit email, from the newest 100 commits up to `sha`, for the history's
 * people (decision 035): git itself knows only names and emails. Asked without a token for a
 * public repo. Best effort: an empty map when GitHub won't say.
 */
export async function loginsOf(
  owner: string,
  repo: string,
  sha: string,
  token: string | null,
  ends = GITHUB,
): Promise<Map<string, string>> {
  const logins = new Map<string, string>();
  const { authorization: _, ...open } = headers("");
  const res = await fetch(`${ends.api}/repos/${owner}/${repo}/commits?sha=${sha}&per_page=100`, {
    headers: token ? headers(token) : open,
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!res?.ok) return logins;
  const list = (await res.json().catch(() => [])) as {
    commit?: { author?: { email?: string } };
    author?: { login?: string } | null;
  }[];
  for (const c of Array.isArray(list) ? list : []) {
    const email = c.commit?.author?.email?.toLowerCase();
    if (email && c.author?.login && !logins.has(email)) logins.set(email, c.author.login);
  }
  return logins;
}

/**
 * Why a repo couldn't be read, for this visitor. GitHub answers "not found" both for a repo that
 * isn't there and for one the asker may not see, so the reason depends on who asked.
 */
export function cantRead(input: string, auth: GithubSignIn, hosted: boolean): string {
  const ref = parseGithubUrl(input);
  const name = ref ? `${ref.owner}/${ref.repo}` : "that repo";
  if (!hosted)
    return `Forma couldn’t read ${name}. Check the spelling, or, if it’s private, that git on this computer can reach it.`;
  if (!auth.token)
    return `Forma couldn’t find a public repo called ${name}. If it’s private, sign in with “Private repo” and open it again. If not, check the spelling.`;
  const listed = auth.repos?.list.some((r) => r.name.toLowerCase() === name.toLowerCase());
  if (listed)
    return `GitHub didn’t let your sign-in read ${name} just now, though it lists it. Sign out of GitHub from “${auth.login}” and sign in again, then open it.`;
  return auth.via === "app"
    ? `Your GitHub sign-in can’t read ${name}. If it’s yours, let Forma read it with “Choose repositories” under “${auth.login}”. If not, check the spelling.`
    : `Your token can’t read ${name}. Check the spelling, or make a token with access to it.`;
}
