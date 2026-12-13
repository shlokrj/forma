/**
 * Knowing when to scan again: file changes in a local folder (commits and checkouts included),
 * or a new commit on a GitHub branch.
 */
import { existsSync, watch as fsWatch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ignore from "ignore";
import { DEFAULT_IGNORED_DIRS, remoteHead } from "../ingest/index.js";
import type { ScanResult } from "../scan.js";

export interface WatchOptions {
  /** Extra gitignore-style patterns, as given to the scan. */
  exclude?: string[];
  respectGitignore?: boolean;
  /** Wait this long after the last change before reporting. Default 400 ms. */
  debounceMs?: number;
  /** How often to ask GitHub for a new commit. Default 2 minutes. */
  pollMs?: number;
  /** For tests: the remote to ask instead of github.com. */
  remoteUrl?: string;
  /** For a private repo: the token to ask GitHub with. */
  token?: string;
}

const DEFAULT_DIRS = new Set(DEFAULT_IGNORED_DIRS);

/** Editor swap files and the like. */
const NOISE = /(^|\/)(\.#[^/]*|[^/]*~|[^/]*\.sw[a-p]|\.DS_Store|4913)$/;

/** Git's own files that change on a commit or checkout. */
const GIT_STATE = /^\.git\/(HEAD|packed-refs|refs\/.*)$/;

/**
 * A filter for changed paths (relative to the root, `/`-separated): true when the change could
 * alter the scan. The root `.gitignore` is read once; nested ones are not.
 */
export async function changeFilter(root: string, options: WatchOptions = {}) {
  const ig = ignore().add(options.exclude ?? []);
  if (options.respectGitignore ?? true) {
    const gi = await readFile(path.join(root, ".gitignore"), "utf8").catch(() => null);
    if (gi) ig.add(gi);
  }
  return (rel: string): boolean => {
    if (rel.startsWith(".git/") || rel === ".git") return GIT_STATE.test(rel);
    if (NOISE.test(rel)) return false;
    if (rel.split("/").some((seg) => DEFAULT_DIRS.has(seg))) return false;
    try {
      return !ig.ignores(rel);
    } catch {
      return true;
    }
  };
}

/**
 * Calls `onChange` (debounced) whenever the source of a scan changes. Returns a function that
 * stops watching. Local folders are watched; GitHub sources are polled for a new commit.
 */
export async function watchSource(
  input: string,
  result: () => ScanResult,
  onChange: (reason: string) => void,
  options: WatchOptions = {},
): Promise<() => void> {
  const debounceMs = options.debounceMs ?? 400;
  const source = result().source;

  // A commit a link named never changes.
  if (source.type === "github" && source.pinned) return () => {};
  if (source.type === "github") {
    const timer = setInterval(() => {
      remoteHead(input, options).then(
        (head) => {
          const seen = result().source;
          if (head && seen.type === "github" && head !== seen.commit) {
            onChange(`new commit ${head.slice(0, 7)}`);
          }
        },
        () => {
          // Offline or rate-limited: try again next time.
        },
      );
    }, options.pollMs ?? 120_000);
    timer.unref();
    return () => clearInterval(timer);
  }

  const root = source.root;
  const relevant = await changeFilter(root, options);
  let pending: ReturnType<typeof setTimeout> | null = null;
  let changed: string | null = null;
  let watcher: FSWatcher;
  try {
    watcher = fsWatch(root, { recursive: true }, (_event, filename) => {
      const rel = filename ? String(filename).split(path.sep).join("/") : null;
      if (rel !== null && !relevant(rel)) return;
      // macOS also reports the watched folder itself, by its own name.
      if (rel === path.basename(root) && !existsSync(path.join(root, rel))) return;
      // Name the latest change: earlier ones in a burst are often side effects of setup.
      changed = rel ?? changed ?? "a file";
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        pending = null;
        const what = changed!;
        changed = null;
        onChange(GIT_STATE.test(what) ? "git state changed" : `${what} changed`);
      }, debounceMs);
    });
  } catch {
    // Some file systems cannot be watched; the Rescan button still works.
    return () => {};
  }
  watcher.on("error", () => watcher.close());
  return () => {
    if (pending) clearTimeout(pending);
    watcher.close();
  };
}
