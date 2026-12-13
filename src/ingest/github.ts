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
  /** Ends the download when whoever asked for it stops waiting. */
  signal?: AbortSignal;
  /**
   * A GitHub token, for private repos (decision 033). It reaches git through its environment as
   * a header for github.com only: never on the command line, in a URL or in the clone's config.
   */
  token?: string;
}

/** Git's environment: never prompting, and with `token` sent to github.com when there is one. */
export function gitEnv(token?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  if (!token) return env;
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    ...env,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

export interface GithubIngestResult extends IngestResult {
  /** Delete the cloned checkout. Safe to call more than once. */
  dispose(): Promise<void>;
}

/** GitHub said no repo is there for whoever asked: the server says why it may be (`cantRead`). */
export const CANT_READ =
  "Forma couldn’t read a repo at that link. Check the spelling, or, if it’s private, that you’re signed in to GitHub with access to it.";

/** What git's own words come down to, for the few things that usually go wrong. */
function plainReason(stderr: string): string | null {
  const branch = stderr.match(/Remote branch (.+) not found/)?.[1];
  if (branch) return `The repo has no branch or tag called ${branch}.`;
  if (/Repository not found|could not read Username|Authentication failed/i.test(stderr))
    return CANT_READ;
  if (/Could not resolve host|Failed to connect|timed out/i.test(stderr))
    return "GitHub could not be reached.";
  return null;
}

async function git(
  args: string[],
  cwd?: string,
  signal?: AbortSignal,
  token?: string,
): Promise<string> {
  try {
    const { stdout } = await run("git", args, {
      cwd,
      env: gitEnv(token),
      maxBuffer: 16 * 1024 * 1024,
      signal,
    });
    return stdout.trim();
  } catch (err) {
    signal?.throwIfAborted();
    const e = err as { stderr?: string; message: string };
    const said = (e.stderr || e.message).trim();
    throw new Error(plainReason(said) ?? `git ${args[0]} failed: ${said}`, { cause: err });
  }
}

/** The commit a GitHub URL's branch or tag points at now, or null if it names no branch or tag. */
export async function remoteHead(
  input: string,
  options: Pick<GithubIngestOptions, "remoteUrl" | "token"> = {},
): Promise<string | null> {
  const ref = parseGithubUrl(input);
  // A commit never moves.
  if (!ref || isCommitRef(ref.ref)) return null;
  const remote = options.remoteUrl ?? `https://github.com/${ref.owner}/${ref.repo}.git`;
  const out = await git(
    ["ls-remote", "--", remote, ref.ref ?? "HEAD"],
    undefined,
    undefined,
    options.token,
  );
  return out.split("\n")[0]?.split("\t")[0] || null;
}

/** Shallow-clone a GitHub repo and collect its Markdown files. */
export async function ingestGithub(
  input: string,
  options: GithubIngestOptions = {},
): Promise<GithubIngestResult> {
  const ref = parseGithubUrl(input);
  if (!ref) throw new Error(`Not a GitHub repository URL: ${input}`);

  const { signal, token } = options;
  const remote = options.remoteUrl ?? `https://github.com/${ref.owner}/${ref.repo}.git`;
  const dir = options.cloneDir ?? (await mkdtemp(path.join(tmpdir(), "forma-gh-")));
  const ownsDir = options.cloneDir === undefined;
  const dispose = async () => {
    if (ownsDir) await rm(dir, { recursive: true, force: true });
  };

  try {
    if (isCommitRef(ref.ref)) await checkoutCommit(remote, dir, ref.ref, signal, token);
    else {
      const args = ["clone", "--depth", "1", "--quiet"];
      if (ref.ref) args.push("--branch", ref.ref);
      args.push("--", remote, dir);
      await git(args, undefined, signal, token);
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
async function checkoutCommit(
  remote: string,
  dir: string,
  sha: string,
  signal?: AbortSignal,
  token?: string,
): Promise<void> {
  try {
    if (sha.length === 40) {
      await git(["init", "--quiet", dir]);
      await git(["fetch", "--depth", "1", "--quiet", "--", remote, sha], dir, signal, token);
      await git(["checkout", "--quiet", "FETCH_HEAD"], dir);
      return;
    }
    await git(
      ["clone", "--filter=blob:none", "--no-checkout", "--quiet", "--", remote, dir],
      undefined,
      signal,
      token,
    );
    // This one downloads the files (a partial clone fetches them as it checks out).
    await git(["checkout", "--quiet", sha], dir, signal, token);
  } catch (err) {
    signal?.throwIfAborted();
    await rm(dir, { recursive: true, force: true });
    try {
      await git(
        ["clone", "--depth", "1", "--quiet", "--branch", sha, "--", remote, dir],
        undefined,
        signal,
        token,
      );
    } catch {
      signal?.throwIfAborted();
      throw new Error(`Commit ${sha.slice(0, 12)} was not found in ${remote}.`, { cause: err });
    }
  }
}
