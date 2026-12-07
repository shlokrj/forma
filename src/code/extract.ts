/**
 * Line-based extraction of symbols, routes and config values from one source file. Regexes per
 * language, so it is fast and never fails to parse; it misses what is spread over many lines.
 */
import type { SourceAnchor } from "../parse/types.js";
import type { CodeLang, CodeRoute, CodeSymbol, ConfigValue, SymbolKind } from "./types.js";
import { parseValue } from "./values.js";

const EXTENSIONS: Record<string, CodeLang> = {
  ts: "ts",
  tsx: "ts",
  mts: "ts",
  cts: "ts",
  js: "js",
  jsx: "js",
  mjs: "js",
  cjs: "js",
  py: "py",
  go: "go",
  php: "php",
  rb: "rb",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  rs: "rust",
  cs: "csharp",
  swift: "swift",
  vue: "vue",
  svelte: "svelte",
};

const ENV_FILE = /(^|\/)\.env(\.(example|sample|dist|template|defaults?))?$/;

/** The language of a path, or null when it is not source code the index reads. */
export function codeLang(path: string): CodeLang | null {
  if (ENV_FILE.test(path)) return "env";
  const base = path.split("/").pop()!;
  if (/\.min\.[cm]?js$|\.d\.ts$|\.(generated|gen|pb)\.\w+$|\.blade\.php$/.test(base)) return null;
  const ext = base.includes(".") ? base.split(".").pop()!.toLowerCase() : "";
  return EXTENSIONS[ext] ?? null;
}

export const isTestPath = (path: string) =>
  /(^|\/)(tests?|__tests__|spec|specs|fixtures?|__mocks__|e2e|cypress|testdata)\//i.test(path) ||
  /[._-](test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|_test\.go$|Tests?\.(php|java|kt|cs)$/.test(path);

type SymbolRule = [RegExp, SymbolKind];

const JS_SYMBOLS: SymbolRule[] = [
  [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, "function"],
  [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, "class"],
  [/^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/, "interface"],
  [/^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^=]*>)?\s*=/, "type"],
  [/^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, "enum"],
  [
    /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/,
    "function",
  ],
  [/^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, "const"],
  [
    /^\s{2,}(?:(?:public|private|protected|static|async|readonly|override|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\([^)]*\)?\s*(?::\s*[^{]+)?\{\s*$/,
    "method",
  ],
];

const SYMBOLS: Partial<Record<CodeLang, SymbolRule[]>> = {
  ts: JS_SYMBOLS,
  js: JS_SYMBOLS,
  vue: JS_SYMBOLS,
  svelte: JS_SYMBOLS,
  py: [
    [/^(?:async\s+)?def\s+([A-Za-z_]\w*)/, "function"],
    [/^\s+(?:async\s+)?def\s+([A-Za-z_]\w*)/, "method"],
    [/^\s*class\s+([A-Za-z_]\w*)/, "class"],
  ],
  go: [
    [/^func\s+\([^)]*\)\s*([A-Za-z_]\w*)/, "method"],
    [/^func\s+([A-Za-z_]\w*)/, "function"],
    [/^type\s+([A-Za-z_]\w*)\s+interface\b/, "interface"],
    [/^type\s+([A-Za-z_]\w*)\s+struct\b/, "class"],
    [/^type\s+([A-Za-z_]\w*)\b/, "type"],
  ],
  php: [
    [/^\s*(?:final\s+|abstract\s+|readonly\s+)*class\s+([A-Za-z_]\w*)/, "class"],
    [/^\s*interface\s+([A-Za-z_]\w*)/, "interface"],
    [/^\s*trait\s+([A-Za-z_]\w*)/, "class"],
    [/^\s*enum\s+([A-Za-z_]\w*)/, "enum"],
    [
      /^\s+(?:(?:public|private|protected|static|final|abstract)\s+)*function\s+&?([A-Za-z_]\w*)/,
      "method",
    ],
    [/^function\s+&?([A-Za-z_]\w*)/, "function"],
  ],
  rb: [
    [/^\s*class\s+([A-Z]\w*(?:::\w+)*)/, "class"],
    [/^\s*module\s+([A-Z]\w*(?:::\w+)*)/, "class"],
    [/^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!]?)/, "method"],
  ],
  java: [
    [
      /^\s*(?:(?:public|private|protected|static|final|abstract|sealed)\s+)*(?:class|record)\s+([A-Za-z_]\w*)/,
      "class",
    ],
    [/^\s*(?:(?:public|private|protected)\s+)*interface\s+([A-Za-z_]\w*)/, "interface"],
    [/^\s*(?:(?:public|private|protected)\s+)*enum\s+([A-Za-z_]\w*)/, "enum"],
    [
      /^\s+(?:(?:public|private|protected|static|final|abstract|synchronized)\s+)+[\w<>[\],\s?]+\s+([a-z]\w*)\s*\(/,
      "method",
    ],
  ],
  kotlin: [
    [/^\s*(?:(?:data|sealed|open|abstract|private|internal)\s+)*class\s+([A-Za-z_]\w*)/, "class"],
    [/^\s*(?:object|interface)\s+([A-Za-z_]\w*)/, "class"],
    [
      /^\s*(?:(?:private|internal|override|suspend|public)\s+)*fun\s+(?:<[^>]+>\s*)?(?:\w+\.)?([A-Za-z_]\w*)/,
      "function",
    ],
  ],
  rust: [
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/, "function"],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/, "class"],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/, "enum"],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/, "interface"],
  ],
  csharp: [
    [
      /^\s*(?:(?:public|private|protected|internal|static|sealed|abstract|partial)\s+)*(?:class|record|struct)\s+([A-Za-z_]\w*)/,
      "class",
    ],
    [/^\s*(?:(?:public|internal)\s+)*interface\s+([A-Za-z_]\w*)/, "interface"],
    [
      /^\s+(?:(?:public|private|protected|internal|static|async|virtual|override)\s+)+[\w<>[\],\s?]+\s+([A-Z]\w*)\s*\(/,
      "method",
    ],
  ],
  swift: [
    [
      /^\s*(?:(?:public|private|internal|final|open)\s+)*(?:class|struct|enum|protocol|actor)\s+([A-Za-z_]\w*)/,
      "class",
    ],
    [/^\s*(?:(?:public|private|internal|static|override)\s+)*func\s+([A-Za-z_]\w*)/, "function"],
  ],
};

/** Words that are never worth indexing as a symbol name. */
const NOT_NAMES = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "function",
  "constructor",
  "else",
  "do",
  "with",
  "super",
  "new",
]);

const METHODS = "get|post|put|patch|delete|del|options|head|all|any";

interface RouteRule {
  re: RegExp;
  /** Groups: [method, path] or [path] with a fixed method. */
  method?: string;
}

const ROUTES: Partial<Record<CodeLang, RouteRule[]>> = {
  js: [
    // express, fastify, koa-router, hono: app.get("/x", …)
    { re: new RegExp(`\\b\\w+\\.(${METHODS})\\(\\s*['"\`](\\/[^'"\`]*)['"\`]`, "i") },
    { re: /\b\w+\.route\(\s*\{[^}]*method:\s*['"](\w+)['"][^}]*url:\s*['"](\/[^'"]*)['"]/i },
  ],
  py: [
    // FastAPI / Flask 2: @app.get("/x"), @router.post("/x")
    { re: new RegExp(`^\\s*@\\w+\\.(${METHODS})\\(\\s*[rf]?['"](\\/[^'"]*)['"]`, "i") },
    // Flask: @app.route("/x", methods=["POST"])
    {
      re: /^\s*@\w+\.route\(\s*[rf]?['"](\/[^'"]*)['"](?:.*methods\s*=\s*\[\s*['"](\w+)['"])?/,
      method: "flask",
    },
    // Django: path("users/<int:id>/", …)
    { re: /^\s*(?:re_)?path\(\s*r?['"]([^'"]*)['"]\s*,/, method: "ANY" },
  ],
  go: [
    { re: /\.(?:HandleFunc|Handle)\(\s*"([^"]+)"/, method: "ANY" },
    { re: /\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete)\(\s*"(\/[^"]*)"/ },
  ],
  php: [
    {
      re: new RegExp(
        `Route::(${METHODS}|match|resource|apiResource)\\(\\s*(?:\\[[^\\]]*\\]\\s*,\\s*)?['"]([^'"]*)['"]`,
        "i",
      ),
    },
  ],
  rb: [
    { re: new RegExp(`^\\s*(${METHODS})\\s+['"](\\/?[^'"]*)['"]`, "i") },
    { re: /^\s*resources?\s+:(\w+)/, method: "RESOURCE" },
  ],
  java: [
    {
      re: /@(Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?\{?\s*"([^"]*)"/,
    },
  ],
  kotlin: [
    {
      re: /@(Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?\[?\s*"([^"]*)"/,
    },
    { re: new RegExp(`^\\s*(${METHODS})\\(\\s*"(\\/[^"]*)"`, "i") },
  ],
  csharp: [
    { re: /\[Http(Get|Post|Put|Patch|Delete)\(\s*"([^"]*)"/ },
    { re: /\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]*)"/ },
  ],
  rust: [
    { re: /#\[(get|post|put|patch|delete)\(\s*"([^"]*)"/ },
    { re: /\.route\(\s*"([^"]+)"\s*,\s*(get|post|put|patch|delete)/, method: "axum" },
  ],
};
ROUTES.ts = ROUTES.js;

/** A line that is only a comment. Python decorators start with `@`, never `#`. */
const COMMENT = /^\s*(\/\/|#(?!\[)|\*|\/\*|--)/;

/** Keys that hold a setting worth checking even outside a config file. */
const SETTING_WORDS =
  /(ttl|timeout|expir|lifetime|max|min|limit|age|duration|interval|delay|retr(y|ies)|attempts|threshold|window|period|length|size|capacity|quota|throttle|rate|cost|rounds|port)/i;

const CONFIG_FILE =
  /(^|\/)(config|settings|conf)(\/|\.|$)|(^|\/)(app|application)\.(ya?ml|properties)$/i;

/** Constants, settings in config files and settings with tell-tale names. */
function configIn(path: string, lang: CodeLang, lines: string[]): ConfigValue[] {
  const out: ConfigValue[] = [];
  const inConfig = CONFIG_FILE.test(path);
  const group = inConfig
    ? path
        .split("/")
        .pop()!
        .replace(/\.[^.]+$/, "")
        .replace(/^(config|settings)$/i, "")
    : "";
  const push = (name: string, valueText: string, line: number) => {
    const value = parseValue(valueText, name);
    if (!value || (value.number === undefined && value.text === undefined)) return;
    // An empty default is not a setting.
    if (lang !== "env" && /^(null|nil|none)$/.test(value.text ?? "")) return;
    // Long strings are prose or markup, not settings.
    if (value.number === undefined && (value.text ?? "").length > 80) return;
    const anchor: SourceAnchor = { path, startLine: line, endLine: line };
    out.push({ name, ...value, anchor });
  };

  lines.forEach((text, i) => {
    const line = i + 1;
    if (lang === "env") {
      const m = text.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*(?:#.*)?$/);
      if (m && m[2] !== "") push(m[1]!, /^['"]/.test(m[2]!) ? m[2]! : JSON.stringify(m[2]!), line);
      return;
    }
    if (COMMENT.test(text)) return;
    // UPPER_CASE constants in any language: const X = …, X = …, define('X', …)
    const constant =
      text.match(
        /^\s*(?:export\s+)?(?:(?:pub|const|let|var|final|static|readonly|private|public|protected|val|internal)\s+)*([A-Z][A-Z0-9_]{2,})\s*(?::\s*[\w<>[\]|. ]+)?\s*:?=\s*(.+)$/,
      ) ?? text.match(/^\s*define\(\s*['"]([A-Z][A-Z0-9_]{2,})['"]\s*,\s*(.+)\)\s*;?\s*$/);
    if (constant) {
      push(constant[1]!, constant[2]!, line);
      return;
    }
    // key: value / 'key' => value / key = value inside objects and config files
    const kv = text.match(/^\s*['"]?([A-Za-z_][\w.-]*)['"]?\s*(?::|=>|=)\s*(.+?)\s*,?\s*$/);
    if (!kv || /^(const|let|var|def|return)$/.test(kv[1]!)) return;
    const pairs: [string, string][] = kv[2]!.startsWith("{")
      ? // An inline object: `cookie: { maxAge: 3600, secure: true },`
        [...kv[2]!.matchAll(/['"]?([A-Za-z_][\w-]*)['"]?\s*(?::|=>)\s*([^,{}]+)/g)].map(
          (m) => [`${kv[1]}.${m[1]}`, m[2]!] as [string, string],
        )
      : [[kv[1]!, kv[2]!]];
    for (const [key, value] of pairs) {
      const last = key.split(".").pop()!;
      if (inConfig || SETTING_WORDS.test(last)) push(group ? `${group}.${key}` : key, value, line);
    }
  });
  return out;
}

const routeMethod = (m: string) => {
  const up = m.toUpperCase();
  return up === "DEL" ? "DELETE" : up === "ALL" || up === "MATCH" || up === "REQUEST" ? "ANY" : up;
};

function routesIn(path: string, lang: CodeLang, lines: string[]): CodeRoute[] {
  const rules = ROUTES[lang] ?? [];
  const out: CodeRoute[] = [];
  lines.forEach((text, i) => {
    if (COMMENT.test(text)) return;
    for (const { re, method } of rules) {
      const m = text.match(re);
      if (!m) continue;
      let verb: string;
      let route: string;
      if (method === "flask") [verb, route] = [m[2] ?? "GET", m[1]!];
      else if (method === "axum") [verb, route] = [m[2]!, m[1]!];
      else if (method) [verb, route] = [method, m[1]!];
      else [verb, route] = [m[1]!, m[2]!];
      if (method === "RESOURCE") route = `/${route}`;
      if (lang === "php" && /resource/i.test(verb)) verb = "RESOURCE";
      const anchor = { path, startLine: i + 1, endLine: i + 1 };
      out.push({ method: routeMethod(verb), path: normalizeRoute(route), anchor });
      break;
    }
  });
  return out;
}

/** `users/{id}`, `/users/:id`, `/users/<int:id>` all read as `/users/:id`. */
export function normalizeRoute(route: string): string {
  const p = route
    .replace(
      /\{(\w+)[^}]*\}|<(?:\w+:)?(\w+)>|\[(?:\.\.\.)?(\w+)\]/g,
      (_m, a, b, c) => `:${a ?? b ?? c}`,
    )
    .replace(/\/+$/, "");
  return p.startsWith("/") ? p || "/" : `/${p}`;
}

const groupsOut = (segments: string) =>
  segments
    .split("/")
    .filter((seg) => seg && !/^\(.*\)$/.test(seg) && !seg.startsWith("@"))
    .join("/");

/** File-based routes: Next.js `app/` and `pages/`, SvelteKit `src/routes/`. */
export function fileRoute(path: string): { method: string; path: string } | null {
  if (isTestPath(path)) return null;
  const kit = path.match(/^(?:.*\/)?src\/routes\/(?:(.*)\/)?\+(page|server)\.(svelte|ts|js)$/);
  if (kit) {
    return {
      method: kit[2] === "server" ? "ANY" : "PAGE",
      path: normalizeRoute(groupsOut(kit[1] ?? "")),
    };
  }
  const app = path.match(/^(?:.*\/)?app\/(?:(.*)\/)?(page|route)\.(tsx?|jsx?|mdx)$/);
  if (app) {
    return {
      method: app[2] === "route" ? "ANY" : "PAGE",
      path: normalizeRoute(groupsOut(app[1] ?? "")),
    };
  }
  const pages = path.match(/^(?:.*\/)?pages\/(.+)\.(tsx?|jsx?)$/);
  if (pages && !/(^|\/)_[^/]+$/.test(pages[1]!)) {
    const route = pages[1]!.replace(/(^|\/)index$/, "");
    return { method: route.startsWith("api") ? "ANY" : "PAGE", path: normalizeRoute(route) };
  }
  return null;
}

export interface FileExtraction {
  symbols: CodeSymbol[];
  routes: CodeRoute[];
  config: ConfigValue[];
}

/** Symbols, routes and config values in one file. */
export function extractCode(path: string, lang: CodeLang, content: string): FileExtraction {
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];
  const rules = SYMBOLS[lang] ?? [];
  // Inside Vue and Svelte files only the <script> block is code.
  let inScript = lang !== "vue" && lang !== "svelte";
  lines.forEach((text, i) => {
    if (!inScript) {
      if (/<script\b/.test(text)) inScript = true;
      return;
    }
    if ((lang === "vue" || lang === "svelte") && /<\/script>/.test(text)) {
      inScript = false;
      return;
    }
    for (const [re, kind] of rules) {
      const m = text.match(re);
      if (!m || NOT_NAMES.has(m[1]!)) continue;
      symbols.push({ name: m[1]!, kind, anchor: { path, startLine: i + 1, endLine: i + 1 } });
      break;
    }
  });

  const routes = routesIn(path, lang, lines);
  const page = fileRoute(path);
  if (page) routes.unshift({ ...page, anchor: { path, startLine: 1, endLine: 1 } });

  return { symbols, routes, config: configIn(path, lang, lines) };
}
