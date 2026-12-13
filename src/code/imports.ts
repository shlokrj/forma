/**
 * What a source file brings in from elsewhere, read line by line like the rest of the index:
 * import statements as written, before they are matched to files (see map.ts).
 */
import type { CodeLang } from "./types.js";

export interface RawImport {
  /** As written: `./db.js`, `@acme/ui`, `app.models`, `.models`, `github.com/acme/x/pkg`. */
  spec: string;
  line: number;
}

const JS = [
  /\bimport\s+(?:type\s+)?(?:[\w$*{}\s,]+?\s+from\s+)?["']([^"']+)["']/g,
  /\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+[\w$]+)?\s+from\s+["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
];

function jsImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  // A multi-line `import {\n a,\n b\n} from "x"` ends on the line with `from`.
  lines.forEach((text, i) => {
    if (!/import|export|require|from/.test(text)) return;
    for (const re of JS) {
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) out.push({ spec: m[1]!, line: i + 1 });
    }
    const tail = text.match(/^\s*\}\s*from\s+["']([^"']+)["']/);
    if (tail) out.push({ spec: tail[1]!, line: i + 1 });
  });
  return out;
}

function pyImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  lines.forEach((text, i) => {
    const from = text.match(/^\s*from\s+(\.*[\w.]*)\s+import\s+(.+)/);
    if (from) {
      const mod = from[1]!;
      // `from . import models` names modules, not things in a module.
      if (/^\.+$/.test(mod)) {
        for (const name of from[2]!.replace(/[()]/g, "").split(",")) {
          const n = name.trim().split(/\s+/)[0];
          if (n && /^\w+$/.test(n)) out.push({ spec: mod + n, line: i + 1 });
        }
      } else out.push({ spec: mod, line: i + 1 });
      return;
    }
    const imp = text.match(/^\s*import\s+([\w., ]+)/);
    if (imp) {
      for (const part of imp[1]!.split(",")) {
        const n = part.trim().split(/\s+/)[0];
        if (n) out.push({ spec: n, line: i + 1 });
      }
    }
  });
  return out;
}

function goImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  let block = false;
  lines.forEach((text, i) => {
    if (/^\s*import\s*\($/.test(text)) return void (block = true);
    if (block && /^\s*\)/.test(text)) return void (block = false);
    const m = block
      ? text.match(/^\s*(?:[\w.]+\s+)?"([^"]+)"/)
      : text.match(/^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/);
    if (m) out.push({ spec: m[1]!, line: i + 1 });
  });
  return out;
}

function rustImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  lines.forEach((text, i) => {
    const use = text.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([\w:]+)/);
    if (use) out.push({ spec: use[1]!, line: i + 1 });
    const mod = text.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/);
    if (mod) out.push({ spec: `mod:${mod[1]}`, line: i + 1 });
  });
  return out;
}

function jvmImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  lines.forEach((text, i) => {
    const m = text.match(/^\s*import\s+(?:static\s+)?([\w.]+)(?:\.\*)?\s*;?\s*$/);
    if (m) out.push({ spec: m[1]!, line: i + 1 });
  });
  return out;
}

function rubyImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  lines.forEach((text, i) => {
    const rel = text.match(/^\s*require_relative\s+["']([^"']+)["']/);
    if (rel) return void out.push({ spec: `./${rel[1]}`, line: i + 1 });
    const req = text.match(/^\s*require\s+["']([^"']+)["']/);
    if (req) out.push({ spec: req[1]!, line: i + 1 });
  });
  return out;
}

function phpImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  lines.forEach((text, i) => {
    const use = text.match(/^\s*use\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;/);
    if (use) return void out.push({ spec: `ns:${use[1]}`, line: i + 1 });
    const req = text.match(
      /\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?["']([^"']+)["']/,
    );
    if (req) out.push({ spec: req[1]!.startsWith("/") ? `.${req[1]}` : req[1]!, line: i + 1 });
  });
  return out;
}

function csharpImports(lines: string[]): RawImport[] {
  const out: RawImport[] = [];
  lines.forEach((text, i) => {
    const m = text.match(/^\s*(?:global\s+)?using\s+(?:static\s+)?([\w.]+)\s*;/);
    if (m) out.push({ spec: `ns:${m[1]}`, line: i + 1 });
  });
  return out;
}

/** Imports in one file, in the order they appear. */
export function importsIn(lang: CodeLang, content: string): RawImport[] {
  const lines = content.split(/\r?\n/);
  switch (lang) {
    case "ts":
    case "js":
    case "vue":
    case "svelte":
      return jsImports(lines);
    case "py":
      return pyImports(lines);
    case "go":
      return goImports(lines);
    case "rust":
      return rustImports(lines);
    case "java":
    case "kotlin":
      return jvmImports(lines);
    case "rb":
      return rubyImports(lines);
    case "php":
      return phpImports(lines);
    case "csharp":
      return csharpImports(lines);
    default:
      return [];
  }
}
