import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { codeLang, extractCode, isTestPath } from "./extract.js";
import type { CodeFile, CodeIndex } from "./types.js";

export * from "./types.js";
export { codeLang, extractCode, fileRoute, isTestPath, normalizeRoute } from "./extract.js";
export * from "./values.js";

export interface CodeIndexOptions {
  /** Source files larger than this are skipped. Default 512 KiB. */
  maxFileBytes?: number;
}

/** Bundled or minified code: lines this long are not written by hand. */
const MAX_AVERAGE_LINE = 300;

/**
 * Index the source files among `files` (paths relative to `root`, as ingestion lists them).
 * Each file is read once; nothing else is.
 */
export async function indexCode(
  root: string,
  files: string[],
  options: CodeIndexOptions = {},
): Promise<CodeIndex> {
  const maxFileBytes = options.maxFileBytes ?? 512 * 1024;
  const index: CodeIndex = {
    files: [],
    paths: files,
    symbols: [],
    routes: [],
    config: [],
    skipped: [],
  };

  for (const rel of files) {
    const lang = codeLang(rel);
    if (!lang) continue;
    const abs = path.join(root, rel);
    const { size } = await stat(abs);
    if (size > maxFileBytes) {
      index.skipped.push({ path: rel, reason: `larger than ${maxFileBytes} bytes` });
      continue;
    }
    const content = await readFile(abs, "utf8");
    const lines = content.split("\n").length;
    if (content.length / lines > MAX_AVERAGE_LINE) {
      index.skipped.push({ path: rel, reason: "looks minified" });
      continue;
    }
    const file: CodeFile = { path: rel, lang, lines, test: isTestPath(rel) };
    index.files.push(file);
    const found = extractCode(rel, lang, content);
    index.symbols.push(...found.symbols);
    // Tests state routes and values to exercise them, not to define them.
    if (file.test) continue;
    index.routes.push(...found.routes);
    index.config.push(...found.config);
  }
  return index;
}
