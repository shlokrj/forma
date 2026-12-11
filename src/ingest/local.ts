import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import ignore, { type Ignore } from "ignore";
import type { IngestResult, IngestedDoc } from "./types.js";

/** Directories that are never worth walking, even without a .gitignore. */
export const DEFAULT_IGNORED_DIRS = [
  ".git",
  "node_modules",
  "bower_components",
  "vendor",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  "target",
  // Sample projects for tests: their docs describe something other than this project.
  "fixtures",
  "__fixtures__",
  "testdata",
];

/** The folders above that hold test samples: not read, but their files exist. */
const FIXTURE_DIRS = new Set(["fixtures", "__fixtures__", "testdata"]);

const MARKDOWN_EXTENSIONS = new Set([".md", ".mdx", ".markdown"]);

/** Agent instruction files that are not plain `.md`. */
const EXTRA_AGENT_FILES = new Set([".cursorrules", ".windsurfrules", ".clinerules"]);

export const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface LocalIngestOptions {
  /** Extra gitignore-style patterns to skip, relative to the root. */
  exclude?: string[];
  /** Respect .gitignore files found while walking. Default true. */
  respectGitignore?: boolean;
  /** Files larger than this are skipped. Default 2 MiB. */
  maxFileBytes?: number;
}

/** True if a relative path should be treated as a doc. */
export function isDocPath(relPath: string): boolean {
  const base = path.posix.basename(relPath);
  if (EXTRA_AGENT_FILES.has(base)) return true;
  const ext = path.posix.extname(base).toLowerCase();
  if (MARKDOWN_EXTENSIONS.has(ext)) return true;
  // Cursor rules: .cursor/rules/*.mdc
  return ext === ".mdc" && relPath.split("/").includes(".cursor");
}

interface IgnoreScope {
  /** Directory (relative to root, posix, "" for root) the rules apply under. */
  base: string;
  ig: Ignore;
}

function isIgnored(scopes: IgnoreScope[], relPath: string, isDir: boolean): boolean {
  for (const { base, ig } of scopes) {
    if (base && !relPath.startsWith(base + "/")) continue;
    const local = base ? relPath.slice(base.length + 1) : relPath;
    if (ig.ignores(isDir ? local + "/" : local)) return true;
  }
  return false;
}

async function readGitignore(dirAbs: string): Promise<string | null> {
  try {
    return await readFile(path.join(dirAbs, ".gitignore"), "utf8");
  } catch {
    return null;
  }
}

/** Walk a local folder and collect every Markdown / agent-instruction file, and every file's path. */
export async function ingestLocal(
  rootInput: string,
  options: LocalIngestOptions = {},
): Promise<IngestResult> {
  const root = path.resolve(rootInput);
  const rootStat = await stat(root).catch(() => null);
  if (!rootStat) throw new Error(`Path does not exist: ${rootInput}`);
  if (!rootStat.isDirectory()) throw new Error(`Not a directory: ${rootInput}`);

  const respectGitignore = options.respectGitignore ?? true;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const defaultDirs = new Set(DEFAULT_IGNORED_DIRS);

  const baseScope: IgnoreScope = { base: "", ig: ignore().add(options.exclude ?? []) };
  const docs: IngestedDoc[] = [];
  const files: string[] = [];
  const skipped: IngestResult["skipped"] = [];
  const present: string[] = [];

  /** List a fixture folder's files without reading them. */
  async function list(dirRel: string): Promise<void> {
    for (const entry of await readdir(path.join(root, dirRel), { withFileTypes: true })) {
      const rel = `${dirRel}/${entry.name}`;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!defaultDirs.has(entry.name) || FIXTURE_DIRS.has(entry.name)) await list(rel);
      } else if (entry.isFile()) present.push(rel);
    }
  }

  async function walk(dirRel: string, scopes: IgnoreScope[]): Promise<void> {
    const dirAbs = path.join(root, dirRel);
    let current = scopes;
    if (respectGitignore) {
      const gi = await readGitignore(dirAbs);
      if (gi !== null) current = [...scopes, { base: dirRel, ig: ignore().add(gi) }];
    }

    const entries = await readdir(dirAbs, { withFileTypes: true });
    for (const entry of entries) {
      const rel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
      // Symlinks are skipped to avoid loops and escaping the root.
      if (entry.isSymbolicLink()) continue;

      if (entry.isDirectory()) {
        if (isIgnored(current, rel, true)) continue;
        if (FIXTURE_DIRS.has(entry.name)) {
          await list(rel);
          continue;
        }
        if (defaultDirs.has(entry.name)) continue;
        await walk(rel, current);
        continue;
      }

      if (!entry.isFile() || isIgnored(current, rel, false)) continue;
      files.push(rel);
      if (!isDocPath(rel)) continue;

      const absolutePath = path.join(root, rel);
      const { size } = await stat(absolutePath);
      if (size > maxFileBytes) {
        skipped.push({ path: rel, reason: `larger than ${maxFileBytes} bytes` });
        continue;
      }
      const content = await readFile(absolutePath, "utf8");
      docs.push({ path: rel, absolutePath, content, size });
    }
  }

  await walk("", [baseScope]);
  docs.sort((a, b) => a.path.localeCompare(b.path));
  files.sort();
  present.sort();

  return { source: { type: "local", root }, root, docs, files, skipped, present };
}
