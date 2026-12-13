/**
 * Finding docs a repo used to have. Some people keep their Markdown out of the repo once a
 * project is built and delete it; the history still has it. Given a GitHub source, this finds the
 * last commit that removed several Markdown files at once and the commit just before it, so the
 * page can offer to read the repo as it was then.
 */
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gitEnv } from "./github.js";
import { DEFAULT_IGNORED_DIRS } from "./local.js";
import type { SourceInfo } from "./types.js";

const run = promisify(execFile);

export interface EarlierDocs {
  /** The commit before the docs were removed: read this one. */
  commit: string;
  /** When that commit was made, ISO 8601. */
  date: string;
  /** How many Markdown files it has (in the scanned folder). */
  docs: number;
  /** The commit that removed them, and its message's first line. */
  removedIn: string;
  removedMessage: string;
  /** A link that opens the repo at `commit`. */
  link: string;
}

const MARKDOWN = ["*.md", "*.mdx", "*.markdown"];
/** Deleting this many docs at once is removing the docs, not tidying one up. */
const MIN_REMOVED = 3;
/** How far back to look: docs removed longer ago than this are not what the reader wants. */
const HISTORY_DEPTH = 1000;

async function git(args: string[], cwd?: string, token?: string): Promise<string> {
  const { stdout } = await run("git", args, {
    cwd,
    env: gitEnv(token),
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trim();
}

/** Markdown anywhere under `sub`, minus folders a scan skips (node_modules, fixtures, …). */
function pathspec(sub: string | undefined): string[] {
  const base = sub ? `${sub.replace(/\/+$/, "")}/` : "";
  return [
    ...MARKDOWN.map((m) => `:(glob)${base}**/${m}`),
    ...DEFAULT_IGNORED_DIRS.map((d) => `:(exclude,glob)**/${d}/**`),
  ];
}

/**
 * In a checkout with history (file contents not needed), the last commit that deleted Markdown
 * and the one before it. Null when no Markdown was ever deleted, or the commit before has none.
 */
export async function findEarlierDocs(
  dir: string,
  rev: string,
  sub?: string,
): Promise<Omit<EarlierDocs, "link"> | null> {
  const spec = pathspec(sub);
  // Every commit that deleted Markdown, newest first, with the files it deleted.
  const log = await git(
    ["log", "--diff-filter=D", "--format=%x00%H%x09%s", "--name-only", rev, "--", ...spec],
    dir,
  );
  const deletions = log
    .split("\0")
    .filter(Boolean)
    .map((block) => {
      const [head = "", ...files] = block.split("\n");
      return { head, count: files.filter((f) => f.trim()).length };
    });
  // A clean-up of the docs, not one stray file: the newest that removed a few at once.
  const removed = (deletions.find((d) => d.count >= MIN_REMOVED) ?? deletions[0])?.head;
  if (!removed) return null;
  const [removedIn, ...message] = removed.split("\t");
  const before = await git(["log", "-1", "--format=%H%x09%cI", `${removedIn}^`], dir).catch(
    () => "",
  );
  if (!before) return null;
  const [commit, date] = before.split("\t");
  const files = await git(["ls-tree", "-r", "--name-only", commit!], dir);
  const skip = new Set(DEFAULT_IGNORED_DIRS);
  const base = sub ? `${sub.replace(/\/+$/, "")}/` : "";
  const docs = files
    .split("\n")
    .filter(
      (f) =>
        f.startsWith(base) &&
        /\.(md|mdx|markdown)$/i.test(f) &&
        !f.split("/").some((part) => skip.has(part)),
    ).length;
  if (!docs) return null;
  return {
    commit: commit!,
    date: date!,
    docs,
    removedIn: removedIn!,
    removedMessage: message.join("\t"),
  };
}

/**
 * For a GitHub source: clone its history without file contents and look. Local folders are not
 * looked at (a link can't open a local folder at a commit).
 */
export async function earlierDocs(
  source: SourceInfo,
  options: { remoteUrl?: string; token?: string } = {},
): Promise<EarlierDocs | null> {
  if (source.type !== "github" || source.pinned) return null;
  const remote = options.remoteUrl ?? `${source.url}.git`;
  const dir = await mkdtemp(path.join(tmpdir(), "forma-history-"));
  try {
    const args = [
      "clone",
      "--filter=blob:none",
      "--no-checkout",
      "--quiet",
      "--depth",
      String(HISTORY_DEPTH),
    ];
    if (source.ref) args.push("--branch", source.ref);
    await git([...args, "--", remote, dir], undefined, options.token);
    const found = await findEarlierDocs(dir, source.commit ?? "HEAD", source.subpath);
    if (!found) return null;
    const where = source.subpath
      ? `/tree/${found.commit}/${source.subpath}`
      : `/commit/${found.commit}`;
    return { ...found, link: `${source.url}${where}` };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
