/**
 * A project's recent history (decision 035): its commits, the people who made them, and who
 * changed which files. It answers "which versions can I open?" and, in a group project, "who did
 * what?". A GitHub repo's history is cloned on its own, without file contents; a local folder's
 * is read from its own `.git`.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gitEnv } from "./github.js";
import type { SourceInfo } from "./types.js";

const run = promisify(execFile);

/** How far back to look. Enough for a term's group project; a big repo's last few months. */
export const HISTORY_DEPTH = 500;

export interface Person {
  name: string;
  /** Their GitHub username, when the commits or GitHub say it. */
  login?: string;
  /** A bot (Dependabot, GitHub Actions, …): listed with its commits, never as a person. */
  bot?: boolean;
  commits: number;
  /** When their first and last commits here were made, ISO 8601. */
  first: string;
  last: string;
}

export interface Commit {
  sha: string;
  /** When it was made (author date), ISO 8601. */
  at: string;
  /** Index into `people`. */
  by: number;
  subject: string;
  /** How many files it changed, in the folder that was read. */
  files: number;
}

export interface History {
  /** Newest first. */
  commits: Commit[];
  /** Most commits first. */
  people: Person[];
  /**
   * For each file (relative to the folder read, as a scan names it) the people who changed it:
   * `[person, commits]`, most first. Files only the oldest commit read "added" are left out when
   * the history was cut short, since that commit stands for everything before it.
   */
  files: Record<string, [number, number][]>;
  /** The history goes back further than was read. */
  more: boolean;
}

const BOT =
  /\[bot\]$|^(dependabot|renovate|github-actions|greenkeeper|snyk-bot|allcontributors)\b/i;
const NOREPLY = /^(?:\d+\+)?([a-z\d](?:[a-z\d-]{0,38}))@users\.noreply\.github\.com$/i;

async function git(args: string[], cwd?: string, token?: string): Promise<string> {
  const { stdout } = await run("git", args, {
    cwd,
    env: gitEnv(token),
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

interface RawCommit {
  sha: string;
  name: string;
  email: string;
  at: string;
  subject: string;
  files: string[];
}

const SEP = "\x1f";
const FORMAT = `%x00%H${SEP}%an${SEP}%ae${SEP}%aI${SEP}%s`;

/** `git log` output in FORMAT with `--name-only`, as commits. */
export function parseLog(out: string): RawCommit[] {
  return out
    .split("\0")
    .filter((b) => b.trim())
    .map((block) => {
      const [head = "", ...rest] = block.split("\n");
      const [sha = "", name = "", email = "", at = "", ...subject] = head.split(SEP);
      return {
        sha,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        at,
        subject: subject.join(SEP),
        files: rest.map((f) => f.trim()).filter(Boolean),
      };
    })
    .filter((c) => /^[0-9a-f]{40}$/.test(c.sha));
}

/**
 * Commits into a history. One person can commit under several emails, or under their username
 * from GitHub's web editor: they are one person when they share a username (from a GitHub
 * no-reply address or `logins`), an email, or a name.
 */
export function historyOf(
  raw: RawCommit[],
  options: { logins?: Map<string, string>; boundary?: Set<string>; more?: boolean } = {},
): History {
  const people: Person[] = [];
  const byKey = new Map<string, number>();
  const personOf = (c: RawCommit): number => {
    const login = options.logins?.get(c.email) ?? c.email.match(NOREPLY)?.[1];
    const keys = [
      login && `login:${login.toLowerCase()}`,
      c.email && `email:${c.email}`,
      c.name && `name:${c.name.toLowerCase()}`,
    ].filter((k): k is string => !!k);
    let at = keys.map((k) => byKey.get(k)).find((i) => i !== undefined);
    if (at === undefined) {
      at = people.length;
      people.push({
        name: c.name || login || c.email,
        commits: 0,
        first: c.at,
        last: c.at,
        ...(BOT.test(c.name) || BOT.test(login ?? "") ? { bot: true } : {}),
      });
    }
    const p = people[at]!;
    if (login && !p.login) p.login = login;
    for (const k of keys) if (!byKey.has(k)) byKey.set(k, at);
    p.commits++;
    if (c.at < p.first) p.first = c.at;
    if (c.at > p.last) p.last = c.at;
    return at;
  };

  const counts = new Map<string, Map<number, number>>();
  const commits: Commit[] = raw.map((c) => {
    const by = personOf(c);
    if (!options.boundary?.has(c.sha)) {
      for (const f of c.files) {
        const m = counts.get(f) ?? new Map<number, number>();
        m.set(by, (m.get(by) ?? 0) + 1);
        counts.set(f, m);
      }
    }
    return { sha: c.sha, at: c.at, by, subject: c.subject, files: c.files.length };
  });

  // Most commits first, and the indexes moved to match.
  const order = people.map((_, i) => i).sort((a, b) => people[b]!.commits - people[a]!.commits);
  const moved = new Map(order.map((from, to) => [from, to]));
  const files: History["files"] = {};
  for (const [f, m] of counts) {
    files[f] = [...m]
      .map(([p, n]): [number, number] => [moved.get(p)!, n])
      .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  }
  return {
    commits: commits.map((c) => ({ ...c, by: moved.get(c.by)! })),
    people: order.map((i) => people[i]!),
    files,
    more: !!options.more,
  };
}

/** Read the log in a git folder, for `rev`, with paths relative to `prefix` ("" for all). */
async function readLog(dir: string, rev: string, prefix: string, depth: number) {
  const out = await git(
    [
      "log",
      `--format=${FORMAT}`,
      "--name-only",
      "--no-renames",
      `-n${depth}`,
      ...(prefix ? [`--relative=${prefix}`] : []),
      rev,
    ],
    dir,
  );
  return parseLog(out);
}

/** The commits a shallow clone stops at: they look as if they added every file. */
async function boundaryOf(dir: string): Promise<Set<string>> {
  const shallow = await git(["rev-parse", "--git-path", "shallow"], dir).catch(() => "");
  if (!shallow.trim()) return new Set();
  const file = path.resolve(dir, shallow.trim());
  const text = await readFile(file, "utf8").catch(() => "");
  return new Set(text.split("\n").filter(Boolean));
}

export interface HistoryOptions {
  remoteUrl?: string;
  token?: string;
  /** Usernames by email, from GitHub, for commits made from addresses that don't say. */
  logins?: (shas: string[]) => Promise<Map<string, string>>;
  depth?: number;
}

/** The history of a scanned source, or null when it has none (a folder that isn't in git). */
export async function readHistory(
  source: SourceInfo,
  options: HistoryOptions = {},
): Promise<History | null> {
  const depth = options.depth ?? HISTORY_DEPTH;
  if (source.type === "local") {
    const prefix = await git(["rev-parse", "--show-prefix"], source.root).catch(() => null);
    if (prefix === null) return null;
    const raw = await readLog(source.root, "HEAD", prefix.trim(), depth + 1).catch(() => null);
    if (!raw?.length) return null;
    const more = raw.length > depth;
    return historyOf(more ? raw.slice(0, depth) : raw, {
      more,
      boundary: await boundaryOf(source.root),
    });
  }

  if (!source.commit) return null;
  const remote = options.remoteUrl ?? `${source.url}.git`;
  const dir = await mkdtemp(path.join(tmpdir(), "forma-history-"));
  try {
    await git(["init", "--quiet", "--bare", dir]);
    // Commits and trees only: who changed which file, without any file's contents.
    await git(
      ["fetch", "--quiet", "--filter=blob:none", `--depth=${depth}`, "--", remote, source.commit],
      dir,
      options.token,
    );
    const prefix = source.subpath ? `${source.subpath.replace(/^\/+|\/+$/g, "")}/` : "";
    const raw = await readLog(dir, source.commit, prefix, depth);
    const boundary = await boundaryOf(dir);
    const logins = options.logins
      ? await options.logins(raw.map((c) => c.sha)).catch(() => undefined)
      : undefined;
    return historyOf(raw, { boundary, more: boundary.size > 0, ...(logins && { logins }) });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
