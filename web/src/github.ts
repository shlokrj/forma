import { useEffect, useSyncExternalStore } from "react";
import { connectGithubToken, fetchGithub, signOutGithub, type GithubStatus } from "./api";

/**
 * This visitor's GitHub sign-in, for private repos (decision 033), shared by every part of the
 * page that shows it. The page only ever knows who is signed in, never the token.
 */
let status: GithubStatus | null = null;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();
const set = (next: GithubStatus) => {
  status = next;
  for (const l of listeners) l();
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

/** The sign-in, asked for once when first needed. Null until known. */
export function useGithub(): GithubStatus | null {
  const now = useSyncExternalStore(subscribe, () => status);
  useEffect(() => {
    if (!status) void refreshGithub();
  }, []);
  return now;
}

export async function connectToken(token: string): Promise<void> {
  set(await connectGithubToken(token));
}

export async function signOut(): Promise<void> {
  set(await signOutGithub());
}
