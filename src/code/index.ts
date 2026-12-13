import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { codeLang, extractCode, isTestPath } from "./extract.js";
import { importsIn } from "./imports.js";
import type { CodeFile, CodeIndex } from "./types.js";

export * from "./types.js";
export { codeLang, extractCode, fileRoute, isTestPath, normalizeRoute } from "./extract.js";
export * from "./values.js";
export { importsIn, type RawImport } from "./imports.js";
export * from "./map.js";
export * from "./describe.js";

export interface CodeIndexOptions {
  /** Source files larger than this are skipped. Default 512 KiB. */
  maxFileBytes?: number;
}

/** Identifier words: `hashPassword`, `SESSION_TTL` and `create-session.ts` all split into words. */
export function wordsOf(text: string): string[] {
  const out = new Set<string>();
  for (const id of text.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []) {
    const parts = id
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .toLowerCase()
      .split(" ");
    for (const p of parts) if (p.length >= 3 && p.length <= 30) out.add(p);
  }
  return [...out].sort();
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
    const file: CodeFile = {
      path: rel,
      lang,
      lines,
      test: isTestPath(rel),
      words: wordsOf(`${rel} ${content}`),
      imports: importsIn(lang, content),
    };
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
