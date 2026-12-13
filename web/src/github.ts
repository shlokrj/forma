import { useEffect, useSyncExternalStore } from "react";
import {
  connectGithubToken,
  fetchGithub,
  fetchRepos,
  signOutGithub,
  type GithubRepo,
  type GithubStatus,
} from "./api";

/**
 * This visitor's GitHub sign-in, for private repos (decision 033), and the repos it can read,
 * shared by every part of the page that shows them. The page only ever knows who is signed in,
 * never the token.
 */
let status: GithubStatus | null = null;
let asking: Promise<void> | null = null;

/** The repos, once listed; "failed" when GitHub would not say. */
export type Repos = GithubRepo[] | "failed" | null;
let repos: Repos = null;
let listing: Promise<void> | null = null;
let listedAt = 0;
/** Who was signed in until GitHub or the server let the sign-in go, without them signing out. */
let ended: string | null = null;
/** Coming back to the page this long after the last list asks GitHub again. */
const STALE_MS = 20_000;

const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};
const set = (next: GithubStatus, chosen = false) => {
  if (status?.connected && !next.connected && !chosen) ended = status.login;
  if (next.connected || chosen) ended = null;
  // Someone else, or nobody: what was listed was theirs.
  if (next.login !== status?.login || !next.connected) {
    repos = null;
    listedAt = 0;
  }
  status = next;
  changed();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Ask the server again: after signing in on GitHub, say. */
export function refreshGithub(): Promise<void> {
  asking ??= fetchGithub()
    .then(set, () => {})
    .finally(() => (asking = null));
  return asking;
}

/** List the repos again; `fresh` past the server's own short memory of them. */
export function refreshRepos(fresh = false): Promise<void> {
  if (!status?.connected) return Promise.resolve();
  const login = status.login;
  listing ??= fetchRepos(fresh)
    .then(
      (list) => list,
      () => "failed" as const,
    )
    .then(async (list) => {
      // Signed out, or in as someone else, while it was asked.
      if (status?.login !== login) return;
      // Not listed: maybe the sign-in itself is gone. Then the page says so, not "didn't list".
      if (list === "failed") {
        await refreshGithub();
        if (!status?.connected) return;
      }
      repos = list;
      listedAt = Date.now();
      changed();
    })
    .finally(() => (listing = null));
  return listing;
}

// Back from GitHub, where repos may have been given to Forma or taken away.
if (typeof window !== "undefined") {
  const back = () => {
    if (document.visibilityState !== "visible" || !status?.connected) return;
    // Whether it is still signed in, then what it can read.
    if (Date.now() - listedAt > STALE_MS) void refreshGithub().then(() => refreshRepos(true));
  };
  window.addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
}

/** The sign-in, asked for once when first needed. Null until known. */
export function useGithub(): GithubStatus | null {
  const now = useSyncExternalStore(subscribe, () => status);
  useEffect(() => {
    if (!status) void refreshGithub();
  }, []);
  return now;
}

/** The repos the sign-in can read, listed once it is known to be there. Null until then. */
export function useRepos(): Repos {
  const github = useGithub();
  const now = useSyncExternalStore(subscribe, () => repos);
  useEffect(() => {
    if (github?.connected && repos === null) void refreshRepos();
  }, [github?.connected, github?.login]);
  return github?.connected ? now : null;
}

export async function connectToken(token: string): Promise<void> {
  set(await connectGithubToken(token));
}

export async function signOut(): Promise<void> {
  set(await signOutGithub(), true);
}

/** The login whose sign-in ended without them signing out, until they sign in again. */
export const useGithubEnded = () => useSyncExternalStore(subscribe, () => ended);
