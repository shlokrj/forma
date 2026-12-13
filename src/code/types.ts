import type { SourceAnchor } from "../parse/types.js";
import type { TimeUnit } from "./values.js";
import type { RawImport } from "./imports.js";

export type CodeLang =
  | "ts"
  | "js"
  | "py"
  | "go"
  | "php"
  | "rb"
  | "java"
  | "kotlin"
  | "rust"
  | "csharp"
  | "swift"
  | "vue"
  | "svelte"
  | "env";

export interface CodeFile {
  path: string;
  lang: CodeLang;
  lines: number;
  /** Tests, specs and fixtures: code that describes behaviour rather than having it. */
  test: boolean;
  /** Every word in the file's identifiers and its path, lowercased and split (`hashPassword` → hash, password). */
  words: string[];
  /** Import statements as written, matched to files when the code map is drawn (map.ts). */
  imports?: RawImport[];
}

export type SymbolKind = "function" | "class" | "interface" | "type" | "enum" | "const" | "method";

export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  anchor: SourceAnchor;
}

export interface CodeRoute {
  /** HTTP method in upper case, or `ANY` / `PAGE` for file-based page routes. */
  method: string;
  path: string;
  anchor: SourceAnchor;
}

export interface ConfigValue {
  /** As written, prefixed with the config file's name where that names the group (`session.lifetime`). */
  name: string;
  raw: string;
  number?: number;
  unit?: TimeUnit;
  text?: string;
  anchor: SourceAnchor;
}

/** What the code says, read with regexes: enough to check docs against, not a parser. */
export interface CodeIndex {
  /** Source files that were read. */
  files: CodeFile[];
  /** Every file in the repo that was not ignored, read or not. */
  paths: string[];
  symbols: CodeSymbol[];
  /** Routes and config values come from non-test files only. */
  routes: CodeRoute[];
  config: ConfigValue[];
  skipped: { path: string; reason: string }[];
}
