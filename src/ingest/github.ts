import { execFile } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ingestLocal, type LocalIngestOptions } from "./local.js";
import type { IngestResult } from "./types.js";

const run = promisify(execFile);

export interface GithubRef {
  owner: string;
  repo: string;
  /** Branch, tag or commit from a `/tree/<ref>` or `/commit/<sha>` URL or `#ref` suffix. */
  ref?: string;
  /** Sub-folder from a `/tree/<ref>/<path>` URL. */
  subpath?: string;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * Parse a GitHub repo reference. Accepts:
 * - https://github.com/owner/repo(.git)
 * - https://github.com/owner/repo/tree/<ref>/<subpath>
 * - https://github.com/owner/repo/commit/<sha> (the repo as it was at that commit)
 * - git@github.com:owner/repo.git
 * - github:owner/repo
 * - any of the above with `#<ref>` appended
 *
 * Returns null if the input is not a GitHub reference.
 * In `/tree/` URLs the first segment after `tree` is taken as the ref, so branch
 * names containing `/` need the `#ref` form instead.
 */
export function parseGithubUrl(input: string): GithubRef | null {
  let s = input.trim();
  let hashRef: string | undefined;
  const hashAt = s.indexOf("#");
  if (hashAt >= 0) {
    hashRef = s.slice(hashAt + 1) || undefined;
    s = s.slice(0, hashAt);
  }

  const m =
    s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i) ??
    s.match(/^git@github\.com:(.+)$/i) ??
    s.match(/^github:(.+)$/i);
  if (!m?.[1]) return null;
  const rest = m[1].replace(/[?].*$/, "").replace(/\/+$/, "");

  const parts = rest.split("/");
  const owner = parts[0];
  let repo = parts[1];
  if (!owner || !repo) return null;
  repo = repo.replace(/\.git$/i, "");
  if (!NAME.test(owner) || !NAME.test(repo)) return null;

  const result: GithubRef = { owner, repo };
  if (parts[2] === "tree" || parts[2] === "blob") {
    if (parts[3]) result.ref = decodeURIComponent(parts[3]);
    const sub = parts.slice(4).map(decodeURIComponent).join("/");
    if (sub) result.subpath = sub;
  } else if ((parts[2] === "commit" || parts[2] === "commits") && parts[3]) {
    // A commit page, or a branch's history page (`/commits/main`).
    result.ref = decodeURIComponent(parts[3]);
  }
  if (hashRef) result.ref = hashRef;
  if (result.ref?.startsWith("-")) return null; // never let a ref look like a git option
  if (result.subpath && result.subpath.split("/").includes("..")) return null;
  return result;
}

/** A commit id rather than a branch or tag name: 7 to 40 hex digits. */
export const isCommitRef = (ref: string | undefined): ref is string =>
  !!ref && /^[0-9a-f]{7,40}$/i.test(ref);

export interface GithubIngestOptions extends LocalIngestOptions {
  /**
   * Clone from this URL instead of https://github.com/owner/repo.git.
   * For mirrors, GitHub Enterprise and tests.
   */
  remoteUrl?: string;
  /** Folder to clone into. Defaults to a new temp folder. */
  cloneDir?: string;
}

export interface GithubIngestResult extends IngestResult {
  /** Delete the cloned checkout. Safe to call more than once. */
  dispose(): Promise<void>;
}

async function git(args: string[], cwd?: string): Promise<string> {
  try {
    const { stdout } = await run("git", args, {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      maxBuffer: 16 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (err) {
    const e = err as { stderr?: string; message: string };
    throw new Error(`git ${args[0]} failed: ${(e.stderr || e.message).trim()}`, {
      cause: err,
    });
  }
}

/** The commit a GitHub URL's branch or tag points at now, or null if it names no branch or tag. */
export async function remoteHead(
  input: string,
  options: Pick<GithubIngestOptions, "remoteUrl"> = {},
): Promise<string | null> {
  const ref = parseGithubUrl(input);
  // A commit never moves.
  if (!ref || isCommitRef(ref.ref)) return null;
  const remote = options.remoteUrl ?? `https://github.com/${ref.owner}/${ref.repo}.git`;
  const out = await git(["ls-remote", "--", remote, ref.ref ?? "HEAD"]);
  return out.split("\n")[0]?.split("\t")[0] || null;
}

/** Shallow-clone a GitHub repo and collect its Markdown files. */
export async function ingestGithub(
  input: string,
  options: GithubIngestOptions = {},
): Promise<GithubIngestResult> {
  const ref = parseGithubUrl(input);
  if (!ref) throw new Error(`Not a GitHub repository URL: ${input}`);

  const remote = options.remoteUrl ?? `https://github.com/${ref.owner}/${ref.repo}.git`;
  const dir = options.cloneDir ?? (await mkdtemp(path.join(tmpdir(), "forma-gh-")));
  const ownsDir = options.cloneDir === undefined;
  const dispose = async () => {
    if (ownsDir) await rm(dir, { recursive: true, force: true });
  };

  try {
    if (isCommitRef(ref.ref)) await checkoutCommit(remote, dir, ref.ref);
    else {
      const args = ["clone", "--depth", "1", "--quiet"];
      if (ref.ref) args.push("--branch", ref.ref);
      args.push("--", remote, dir);
      await git(args);
    }
    const commit = await git(["rev-parse", "HEAD"], dir);

    const root = ref.subpath ? path.join(dir, ref.subpath) : dir;
    if (!(await stat(root).catch(() => null))?.isDirectory()) {
      throw new Error(`Folder not found in repository: ${ref.subpath}`);
    }
    const local = await ingestLocal(root, options);

    const url = `https://github.com/${ref.owner}/${ref.repo}`;
    return {
      ...local,
      source: {
        type: "github",
        url,
        owner: ref.owner,
        repo: ref.repo,
        ...(ref.ref && !isCommitRef(ref.ref) ? { ref: ref.ref } : {}),
        commit,
        ...(isCommitRef(ref.ref) ? { pinned: true } : {}),
        ...(ref.subpath ? { subpath: ref.subpath } : {}),
      },
      dispose,
    };
  } catch (err) {
    await dispose();
    throw err;
  }
}

/**
 * Check out one commit. A full id is fetched alone, which GitHub allows; a short one needs the
 * history to resolve it, so the repo is cloned without file contents first. A name that only
 * looks like an id (a branch called "deadbeef") is tried as a branch last.
 */
async function checkoutCommit(remote: string, dir: string, sha: string): Promise<void> {
  try {
    if (sha.length === 40) {
      await git(["init", "--quiet", dir]);
      await git(["fetch", "--depth", "1", "--quiet", "--", remote, sha], dir);
      await git(["checkout", "--quiet", "FETCH_HEAD"], dir);
      return;
    }
    await git(["clone", "--filter=blob:none", "--no-checkout", "--quiet", "--", remote, dir]);
    await git(["checkout", "--quiet", sha], dir);
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    try {
      await git(["clone", "--depth", "1", "--quiet", "--branch", sha, "--", remote, dir]);
    } catch {
      throw new Error(`Commit ${sha.slice(0, 12)} was not found in ${remote}.`, { cause: err });
    }
  }
}
