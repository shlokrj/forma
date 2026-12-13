/**
 * The project read from its code alone (decision 028): its files grouped into a handful of parts,
 * the imports between them, the services it talks to and what it is built with. No model is
 * needed, so it works for any repo, with or without docs, and every part names real folders.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CodeFile, CodeIndex, CodeLang } from "./types.js";

export type PartKind =
  "web" | "server" | "data" | "cli" | "worker" | "shared" | "config" | "infra" | "module";

export interface CodePart {
  /** `code:src/auth`, stable between scans while the folder is. */
  id: string;
  name: string;
  /** The folder it is, or the file when a part is one file; `""` is the repo's top level. */
  folder: string;
  /** Only the files directly in `folder`, not its subfolders. */
  shallow?: boolean;
  /** With `shallow`: also the folders in it too small to be parts of their own. */
  rest?: boolean;
  kind: PartKind;
  files: string[];
  lines: number;
  /** Languages by files, most first. */
  langs: { lang: CodeLang; files: number }[];
  /** The files the rest of the code imports most, with how many files import each. */
  key: { path: string; users: number }[];
  routes: number;
  /** Where a program starts: a CLI, a server, a main. */
  entries: string[];
  /** The package's own name, from its manifest, when the part is a package. */
  pkg?: string;
  /** What a model called it, and what it said it does (decision 029). */
  title?: string;
  summary?: string;
}

export interface CodeLink {
  from: string;
  to: string;
  /** Import statements from one part into the other. */
  count: number;
  examples: { path: string; line: number; target: string }[];
}

export type ServiceKind =
  | "database"
  | "cache"
  | "payments"
  | "model"
  | "storage"
  | "email"
  | "messages"
  | "queue"
  | "auth"
  | "monitoring"
  | "api";

export interface CodeService {
  id: string;
  name: string;
  kind: ServiceKind;
  /** Parts that use it, and one place each does. */
  users: { part: string; path: string; line: number }[];
  /** Where else it shows: `docker-compose.yml` runs it. */
  runs?: string;
  /** The library the code reaches it through, when that is not the service's own: Prisma. */
  via?: string;
}

export interface CodeMap {
  files: number;
  lines: number;
  tests: number;
  langs: { lang: CodeLang; files: number; lines: number }[];
  frameworks: string[];
  parts: CodePart[];
  links: CodeLink[];
  services: CodeService[];
  /** The model that named and described the parts, and what it said the project does. */
  describedBy?: string;
  about?: string;
}

/** Folders that hold the code rather than name a part of it. */
const WRAPPERS = new Set(["src", "lib", "source", "sources", "app", "pkg", "internal", "main"]);
/** Folders a name skips: `web/src` is called Web. */
const NAME_WRAPPERS = new Set(["src", "source", "sources", "main", "app"]);
/** Folders kept whole: their files are samples and tools around the project, not parts of it. */
const WHOLE =
  /^_?(examples?|samples?|demos?|docs?|benches|benchmarks?|bench|fuzz|experiments?|scripts|tools|e2e|playground|stories|storybook|\.storybook|migrations)$/i;

const MAX_PARTS = 16;

const CONFIG_FILE =
  /(^|\/)([\w.-]+\.(config|setup)\.\w+|instrumentation(-client)?\.\w+|\.?eslintrc\.\w+|setup\.py|conftest\.py|noxfile\.py|gulpfile\.\w+|Gruntfile\.\w+|build\.rs|build\.gradle\.kts|settings\.gradle\.kts)$/;

const ACRONYMS = new Set([
  "api",
  "ui",
  "cli",
  "db",
  "sql",
  "http",
  "io",
  "id",
  "url",
  "ml",
  "ai",
  "mcp",
  "sdk",
  "css",
  "js",
  "ts",
  "ux",
  "jwt",
  "llm",
  "orm",
  "rpc",
  "grpc",
]);

/** `session-store` → "Session store", `api` → "API". */
export function humanize(name: string): string {
  const words = name
    .replace(/^@[^/]+\//, "")
    .replace(/\.\w+$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_.-]+/)
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.toLowerCase()));
  if (!words.length) return name;
  const [first, ...rest] = words;
  return [first![0]!.toUpperCase() + first!.slice(1), ...rest].join(" ");
}

interface Group {
  dir: string;
  files: CodeFile[];
  /** Only the files directly in `dir`. */
  shallow?: boolean;
  /** One file. */
  file?: boolean;
  /** The config files at the top: setup, not a part of the program. */
  setup?: boolean;
  /** Not worth splitting further. */
  whole?: boolean;
  /** Holds small folders as well as the files directly in `dir`. */
  lumped?: boolean;
}

/** Depth below the top, not counting folders that only wrap code. */
const depthOf = (dir: string) =>
  dir.split("/").filter((s) => s && !WRAPPERS.has(s.toLowerCase())).length;
const weight = (g: Group) => g.files.length / (1 + 0.5 * depthOf(g.dir));

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const under = (dir: string, p: string) => dir === "" || p.startsWith(`${dir}/`);

/** Files under `g` split by the folder below it; files directly in it come back as `direct`. */
function children(g: Group) {
  const kids = new Map<string, CodeFile[]>();
  const direct: CodeFile[] = [];
  for (const f of g.files) {
    const rest = g.dir ? f.path.slice(g.dir.length + 1) : f.path;
    const cut = rest.indexOf("/");
    if (cut < 0) direct.push(f);
    else {
      const key = rest.slice(0, cut);
      kids.set(key, [...(kids.get(key) ?? []), f]);
    }
  }
  return { kids, direct };
}

/**
 * Split the code into parts, biggest folder first, until no part holds most of the code or there
 * are enough parts to read at a glance.
 */
export function groupFiles(files: CodeFile[]): Group[] {
  const total = files.length;
  if (!total) return [];
  const setup = files.filter((f) => CONFIG_FILE.test(f.path));
  const rest = files.filter((f) => !setup.includes(f));
  let groups: Group[] = rest.length ? [{ dir: "", files: rest }] : [];
  // Too small to be a part of its own, in files and in lines: it goes in with its folder.
  const totalLines = files.reduce((n, f) => n + f.lines, 0);
  const isSmall = (fs: CodeFile[]) =>
    total >= 30 &&
    fs.length < Math.max(2, total * 0.03) &&
    fs.reduce((n, f) => n + f.lines, 0) < totalLines * 0.015;
  for (let guard = 0; guard < 200; guard++) {
    // The biggest part splits first, and one near the top before one already deep, so both
    // halves of a repo (a frontend and a backend) get split about as far.
    const open = groups
      .filter(
        (g) =>
          !g.shallow &&
          !g.file &&
          !g.whole &&
          g.files.length > 1 &&
          (groups.length < 4 || g.files.length >= total * 0.12) &&
          !WHOLE.test(g.dir.split("/").pop()!),
      )
      .sort((a, b) => weight(b) - weight(a));
    const g = open[0];
    if (!g) break;
    if (groups.length >= 8 && g.files.length < total * 0.2) break;
    const { kids, direct } = children(g);
    // A folder that only wraps another (src/, src/app/) is passed through.
    if (kids.size === 1 && !direct.length) {
      const [name, inner] = [...kids][0]!;
      groups = groups.map((x) =>
        x === g ? { dir: g.dir ? `${g.dir}/${name}` : name, files: inner } : x,
      );
      continue;
    }
    const room = MAX_PARTS - (groups.length - 1);
    if (room < 3) break;
    const join = (name: string) => (g.dir ? `${g.dir}/${name}` : name);
    const sorted = [...kids]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([name, fs]) => ({ dir: join(name), files: fs }));
    let next: Group[] = sorted.filter((k) => !isSmall(k.files));
    let loose = [...direct, ...sorted.filter((k) => isSmall(k.files)).flatMap((k) => k.files)];
    const lumped = loose.length > direct.length;
    // A small project's top files are parts of their own: server.ts, db.ts.
    const top = depthOf(g.dir) === 0 && !lumped;
    if (top && loose.length <= 3 && next.length + loose.length <= room) {
      next.push(...loose.map((f) => ({ dir: f.path, files: [f], file: true })));
      loose = [];
    }
    if (next.length + (loose.length ? 1 : 0) > room) {
      // The smallest folders go in with the files that sit directly in this one.
      const keep = Math.max(1, room - 1);
      loose = [...loose, ...next.slice(keep).flatMap((k) => k.files)];
      next = next.slice(0, keep);
    }
    // Nothing gained: the folder would come back as one part.
    if (!next.length) {
      g.whole = true;
      continue;
    }
    // One folder and a stray file or two: the folder, with them in it (web/ is web/src).
    if (next.length === 1 && loose.length && isSmall(loose)) {
      groups = groups.map((x) =>
        x === g ? { dir: next[0]!.dir, files: [...next[0]!.files, ...loose] } : x,
      );
      continue;
    }
    if (loose.length)
      next.push({ dir: g.dir, files: loose, shallow: true, ...(lumped ? { lumped: true } : {}) });
    groups = groups.flatMap((x) => (x === g ? next : [x]));
  }
  // A part is named for the deepest folder that holds all of it: packages/ui, not packages.
  for (const g of groups) {
    if (g.shallow || g.file || !g.files.length) continue;
    let common = dirOf(g.files[0]!.path);
    for (const f of g.files) while (common && !under(common, f.path)) common = dirOf(common);
    if (common.length > g.dir.length) g.dir = common;
  }
  if (setup.length) groups.push({ dir: "", files: setup, shallow: true, setup: true });
  return groups;
}

// ─── Kinds ──────────────────────────────────────────────────────────────────

const KIND_WORDS: [PartKind, RegExp][] = [
  [
    "web",
    /^(web|webapp|client|frontend|front|ui|components?|pages|views|screens|www|public|static|styles|hooks|widgets|layouts|site|ui-kit|design-system|mobile|ios|android|extension)$/,
  ],
  [
    "server",
    /^(server|api|backend|routes?|routers?|handlers?|controllers?|endpoints?|http|rest|graphql|middlewares?|resolvers|web-?server)$/,
  ],
  [
    "data",
    /^(db|database|models?|schemas?|migrations?|store|stores|repositor(y|ies)|prisma|entities|dao|orm|sql|data|persistence|storage|alembic)$/,
  ],
  ["cli", /^(cli|cmd|bin|commands?|scripts?|tools?)$/],
  ["worker", /^(workers?|jobs?|queues?|cron|consumers?|background|celery)$/],
  [
    "infra",
    /^(infra|infrastructure|deploy|deployment|terraform|k8s|kubernetes|docker|ops|\.github|ci|helm)$/,
  ],
  ["config", /^(config|configs|configuration|settings|setup)$/],
  ["shared", /^(shared|common|utils?|lib|libs|core|helpers?|types|internal|pkg|support|base)$/],
];

const UI_LANGS = /\.(tsx|jsx|vue|svelte)$/;

function kindOf(g: Group, routes: number, entries: string[]): PartKind {
  if (g.setup) return "config";
  const segs = (g.file ? g.dir.replace(/\.\w+$/, "") : g.dir).toLowerCase().split("/").reverse();
  const mostlyUi = g.files.filter((f) => UI_LANGS.test(f.path)).length >= g.files.length / 2;
  for (const seg of segs) {
    if (WRAPPERS.has(seg) && seg !== "lib" && seg !== "internal" && seg !== "pkg") continue;
    const word = KIND_WORDS.find(([, re]) => re.test(seg))?.[0];
    // Routes and pages drawn as components are the web app's, not a server's.
    if (word && !(word === "server" && mostlyUi)) return word;
    break;
  }
  if (mostlyUi) return "web";
  if (routes > 0) return "server";
  if (entries.some((e) => /(^|\/)(cli|bin|cmd)\b|cli\.\w+$/.test(e))) return "cli";
  for (const seg of segs) for (const [kind, re] of KIND_WORDS) if (re.test(seg)) return kind;
  return "module";
}

// ─── Manifests ──────────────────────────────────────────────────────────────

interface Manifests {
  /** Package folder → its name, for every package.json. */
  npm: Map<string, { name?: string; bin: string[]; main?: string; deps: string[] }>;
  /** Alias prefix → folders it points to, from tsconfig and jsconfig `paths`. */
  aliases: { prefix: string; targets: string[] }[];
  /** Folders a bare import starts from: tsconfig `baseUrl`. */
  bases: string[];
  /** go.mod folder → module path. */
  goModules: { dir: string; module: string }[];
  /** Cargo.toml folder → crate name (with `-` as `_`). */
  crates: { dir: string; name: string }[];
  /** Folders with a Python project file, where absolute imports start. */
  pyRoots: string[];
  /** Images docker compose runs. */
  images: { image: string; path: string }[];
}

const readText = (root: string, rel: string) =>
  readFile(path.join(root, rel), "utf8").catch(() => null);

function parseJsonc(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    try {
      const plain = text
        .replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, s: string) => s ?? "")
        .replace(/,(\s*[}\]])/g, "$1");
      return JSON.parse(plain);
    } catch {
      return null;
    }
  }
}

async function readManifests(root: string, paths: string[]): Promise<Manifests> {
  const m: Manifests = {
    npm: new Map(),
    aliases: [],
    bases: [],
    goModules: [],
    crates: [],
    pyRoots: [],
    images: [],
  };
  for (const p of paths) {
    const base = p.split("/").pop()!;
    const dir = dirOf(p);
    if (base === "package.json") {
      const j = parseJsonc((await readText(root, p)) ?? "") as Record<string, unknown> | null;
      if (!j) continue;
      const bin =
        typeof j.bin === "string"
          ? [j.bin]
          : j.bin && typeof j.bin === "object"
            ? Object.values(j.bin).filter((v): v is string => typeof v === "string")
            : [];
      const deps = Object.keys({
        ...(j.dependencies as object | undefined),
        ...(j.devDependencies as object | undefined),
      });
      m.npm.set(dir, {
        ...(typeof j.name === "string" ? { name: j.name } : {}),
        bin: bin.map((b) => path.posix.join(dir, b)),
        ...(typeof j.main === "string" ? { main: path.posix.join(dir, j.main) } : {}),
        deps,
      });
    } else if (/^[jt]sconfig(\.[\w-]+)?\.json$/.test(base)) {
      const j = parseJsonc((await readText(root, p)) ?? "") as {
        compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
      } | null;
      const opts = j?.compilerOptions;
      if (!opts) continue;
      const baseUrl = path.posix.join(dir, opts.baseUrl ?? ".");
      if (opts.baseUrl) m.bases.push(baseUrl === "." ? "" : baseUrl);
      for (const [pattern, targets] of Object.entries(opts.paths ?? {})) {
        const prefix = pattern.replace(/\*$/, "");
        if (!prefix || !Array.isArray(targets)) continue;
        m.aliases.push({
          prefix,
          targets: targets.map((t) => {
            const joined = path.posix.join(baseUrl, t.replace(/\*$/, ""));
            return joined === "." ? "" : joined.replace(/\/$/, "");
          }),
        });
      }
    } else if (base === "go.mod") {
      const mod = (await readText(root, p))?.match(/^module\s+(\S+)/m);
      if (mod) m.goModules.push({ dir, module: mod[1]! });
    } else if (base === "Cargo.toml") {
      const name = (await readText(root, p))?.match(/\[package\][^[]*?\bname\s*=\s*"([^"]+)"/);
      m.crates.push({ dir, name: (name?.[1] ?? "").replace(/-/g, "_") });
    } else if (/^(pyproject\.toml|setup\.py|setup\.cfg|manage\.py|requirements\.txt)$/.test(base)) {
      if (!m.pyRoots.includes(dir)) m.pyRoots.push(dir);
    } else if (/^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(base)) {
      for (const im of (await readText(root, p))?.matchAll(/^\s*image:\s*["']?([\w./-]+)/gm) ?? [])
        m.images.push({ image: im[1]!.split("/").pop()!, path: p });
    }
  }
  m.aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  return m;
}

// ─── Resolving imports ──────────────────────────────────────────────────────

const JS_EXT = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "vue", "svelte"];
const NODE_BUILTINS =
  /^(node:|fs$|path$|os$|url$|util$|http$|https$|crypto$|events$|stream$|child_process$|assert$|buffer$|zlib$|net$|tls$|readline$|worker_threads$|module$|process$|querystring$|timers$|vm$|dns$|perf_hooks$)/;

/** What an import ended up as: a file of this repo, an outside package, or nothing worth noting. */
type Resolved = { file: string } | { pkg: string } | null;

function makeResolver(code: CodeFile[], m: Manifests) {
  const all = new Set(code.map((f) => f.path));
  const filesIn = new Map<string, string[]>();
  for (const p of all) filesIn.set(dirOf(p), [...(filesIn.get(dirOf(p)) ?? []), p]);
  // Path suffixes, for languages that import by package path (Java, Kotlin, PHP, C#).
  const suffix = new Map<string, string>();
  const dirSuffix = new Map<string, string>();
  for (const p of all) {
    const segs = p
      .replace(/\.\w+$/, "")
      .toLowerCase()
      .split("/");
    for (let i = 0; i < segs.length; i++) {
      const key = segs.slice(i).join("/");
      if (!suffix.has(key)) suffix.set(key, p);
      if (i < segs.length - 1) {
        const dkey = segs.slice(i, -1).join("/");
        if (!dirSuffix.has(dkey)) dirSuffix.set(dkey, p);
      }
    }
  }
  const npmByName = new Map(
    [...m.npm].filter(([, v]) => v.name).map(([dir, v]) => [v.name!, { dir, ...v }]),
  );

  const tryJs = (p: string): string | null => {
    const clean = path.posix.normalize(p).replace(/^\.\//, "").replace(/\/$/, "");
    if (clean.startsWith("..")) return null;
    if (all.has(clean)) return clean;
    const noExt = clean.replace(/\.(js|jsx|mjs|cjs)$/, "");
    for (const ext of JS_EXT) if (all.has(`${noExt}.${ext}`)) return `${noExt}.${ext}`;
    for (const ext of JS_EXT) if (all.has(`${clean}/index.${ext}`)) return `${clean}/index.${ext}`;
    return null;
  };
  const anyIn = (dir: string, prefer: RegExp) => {
    const list = (filesIn.get(dir) ?? []).filter((f) => !/_test\.go$/.test(f)).sort();
    return list.find((f) => prefer.test(f)) ?? list[0] ?? null;
  };

  const js = (from: string, spec: string): Resolved => {
    if (spec.startsWith(".")) {
      const f = tryJs(path.posix.join(dirOf(from), spec));
      return f ? { file: f } : null;
    }
    if (spec.startsWith("/")) return null;
    for (const a of m.aliases) {
      if (!spec.startsWith(a.prefix)) continue;
      for (const t of a.targets) {
        const f = tryJs(path.posix.join(t || ".", spec.slice(a.prefix.length)));
        if (f) return { file: f };
      }
    }
    const pkgName = spec.startsWith("@")
      ? spec.split("/").slice(0, 2).join("/")
      : spec.split("/")[0]!;
    const local = npmByName.get(pkgName);
    if (local) {
      const sub = spec.slice(pkgName.length + 1);
      const f =
        (sub &&
          (tryJs(path.posix.join(local.dir, "src", sub)) ??
            tryJs(path.posix.join(local.dir, sub)))) ||
        (local.main && tryJs(local.main.replace(/^(.*\/)?dist\//, "$1src/"))) ||
        tryJs(path.posix.join(local.dir, "src/index")) ||
        tryJs(path.posix.join(local.dir, "index")) ||
        anyIn(path.posix.join(local.dir, "src"), /index\./) ||
        anyIn(local.dir, /index\./);
      return f ? { file: f } : null;
    }
    if (/^[@~#]\//.test(spec)) {
      // `@/x` with no tsconfig to say where: the nearest package's src.
      let dir = dirOf(from);
      while (dir && !m.npm.has(dir)) dir = dirOf(dir);
      const f =
        tryJs(path.posix.join(dir, "src", spec.slice(2))) ??
        tryJs(path.posix.join(dir, spec.slice(2)));
      return f ? { file: f } : null;
    }
    for (const b of m.bases) {
      const f = tryJs(path.posix.join(b || ".", spec));
      if (f) return { file: f };
    }
    if (NODE_BUILTINS.test(spec)) return null;
    return { pkg: pkgName };
  };

  const pyRoots = ["", "src", ...m.pyRoots, ...m.pyRoots.map((r) => (r ? `${r}/src` : "src"))];
  const py = (from: string, spec: string): Resolved => {
    const tryMod = (base: string): string | null => {
      for (const p of [`${base}.py`, `${base}/__init__.py`]) if (all.has(p)) return p;
      return null;
    };
    if (spec.startsWith(".")) {
      const dots = spec.match(/^\.+/)![0].length;
      let dir = dirOf(from);
      for (let i = 1; i < dots; i++) dir = dirOf(dir);
      const rest = spec.slice(dots).replace(/\./g, "/");
      const f = rest ? tryMod(path.posix.join(dir || ".", rest).replace(/^\.\//, "")) : null;
      return f ? { file: f } : null;
    }
    const segs = spec.split(".");
    for (const r of new Set(pyRoots)) {
      // `from app.models import User` may name a module or a thing inside one.
      for (let n = segs.length; n >= 1; n--) {
        const f = tryMod(path.posix.join(r || ".", ...segs.slice(0, n)).replace(/^\.\//, ""));
        if (f) return { file: f };
      }
    }
    return { pkg: segs[0]! };
  };

  const go = (_from: string, spec: string): Resolved => {
    for (const mod of m.goModules) {
      if (spec !== mod.module && !spec.startsWith(`${mod.module}/`)) continue;
      const dir = path.posix.join(mod.dir || ".", spec.slice(mod.module.length + 1));
      const f = anyIn(dir === "." ? "" : dir, /\.go$/);
      return f ? { file: f } : null;
    }
    if (!spec.includes(".")) return null;
    return { pkg: spec };
  };

  const rust = (from: string, spec: string): Resolved => {
    const crate =
      m.crates.filter((c) => under(c.dir, from)).sort((a, b) => b.dir.length - a.dir.length)[0] ??
      null;
    const src = crate ? path.posix.join(crate.dir || ".", "src").replace(/^\.\//, "") : "src";
    const tryRs = (base: string): string | null => {
      for (const p of [`${base}.rs`, `${base}/mod.rs`]) if (all.has(p)) return p;
      return null;
    };
    if (spec.startsWith("mod:")) {
      const name = spec.slice(4);
      const stem = from.split("/").pop()!.replace(/\.rs$/, "");
      const dir = /^(mod|lib|main)$/.test(stem) ? dirOf(from) : path.posix.join(dirOf(from), stem);
      const f = tryRs(path.posix.join(dir || ".", name).replace(/^\.\//, ""));
      return f ? { file: f } : null;
    }
    const segs = spec.split("::");
    const head = segs[0]!;
    let base: string;
    if (head === "crate") base = src;
    else if (head === "super" || head === "self") {
      const stem = from.split("/").pop()!.replace(/\.rs$/, "");
      const own = /^(mod|lib|main)$/.test(stem) ? dirOf(from) : path.posix.join(dirOf(from), stem);
      base = head === "self" ? own : dirOf(own);
    } else {
      const other = m.crates.find((c) => c.name === head);
      if (other) {
        const lib = path.posix.join(other.dir || ".", "src/lib.rs").replace(/^\.\//, "");
        const crateSrc = path.posix.join(other.dir || ".", "src").replace(/^\.\//, "");
        const rest = segs.slice(1);
        for (let n = rest.length; n >= 1; n--) {
          const f = tryRs(path.posix.join(crateSrc, ...rest.slice(0, n)));
          if (f) return { file: f };
        }
        return all.has(lib) ? { file: lib } : null;
      }
      if (/^(std|core|alloc)$/.test(head)) return null;
      return { pkg: head };
    }
    const rest = segs.slice(1);
    for (let n = rest.length; n >= 1; n--) {
      const f = tryRs(path.posix.join(base || ".", ...rest.slice(0, n)).replace(/^\.\//, ""));
      if (f) return { file: f };
    }
    return null;
  };

  /** Java, Kotlin, PHP and C#: a package or namespace path matched to the end of a file's path. */
  const byPath = (spec: string, sep: string): Resolved => {
    const segs = spec.toLowerCase().split(sep).filter(Boolean);
    for (let i = 0; i < Math.max(1, segs.length - 1); i++) {
      const key = segs.slice(i).join("/");
      const f = suffix.get(key) ?? dirSuffix.get(key);
      if (f && key.includes("/")) return { file: f };
    }
    return { pkg: segs.slice(0, 2).join(sep) };
  };

  const ruby = (from: string, spec: string): Resolved => {
    if (spec.startsWith(".")) {
      const p = path.posix.join(dirOf(from), spec).replace(/\.rb$/, "");
      return all.has(`${p}.rb`) ? { file: `${p}.rb` } : null;
    }
    for (const r of ["lib", "app", ""]) {
      const p = path.posix.join(r || ".", `${spec}.rb`).replace(/^\.\//, "");
      if (all.has(p)) return { file: p };
    }
    return { pkg: spec.split("/")[0]! };
  };

  return (file: CodeFile, spec: string): Resolved => {
    switch (file.lang) {
      case "ts":
      case "js":
      case "vue":
      case "svelte":
        return js(file.path, spec);
      case "py":
        return py(file.path, spec);
      case "go":
        return go(file.path, spec);
      case "rust":
        return rust(file.path, spec);
      case "java":
      case "kotlin":
        return byPath(spec, ".");
      case "php": {
        if (spec.startsWith("ns:")) return byPath(spec.slice(3), "\\");
        const p = path.posix.normalize(path.posix.join(dirOf(file.path), spec));
        return all.has(p) ? { file: p } : null;
      }
      case "csharp":
        return byPath(spec.slice(3), ".");
      case "rb":
        return ruby(file.path, spec);
      default:
        return null;
    }
  };
}

// ─── Services and frameworks ────────────────────────────────────────────────

const SERVICES: {
  id: string;
  name: string;
  kind: ServiceKind;
  re: RegExp;
  image?: RegExp;
  /** A library in front of a database: drawn as the database when the code names which. */
  orm?: true;
}[] = [
  {
    id: "postgres",
    name: "Postgres",
    kind: "database",
    re: /^(pg|postgres|pg-promise|@neondatabase\/serverless|@vercel\/postgres|psycopg2?|asyncpg|github\.com\/(lib\/pq|jackc\/pgx)|tokio_postgres|sqlx)$/,
    image: /^(postgres|postgis)/,
  },
  {
    id: "mysql",
    name: "MySQL",
    kind: "database",
    re: /^(mysql2?|pymysql|MySQLdb|github\.com\/go-sql-driver\/mysql)$/,
    image: /^(mysql|mariadb)/,
  },
  {
    id: "sqlite",
    name: "SQLite",
    kind: "database",
    re: /^(sqlite3|better-sqlite3|@libsql\/client|rusqlite|github\.com\/mattn\/go-sqlite3)$/,
  },
  {
    id: "mongodb",
    name: "MongoDB",
    kind: "database",
    re: /^(mongodb|mongoose|pymongo|motor|go\.mongodb\.org\/mongo-driver)$/,
    image: /^mongo/,
  },
  { id: "prisma", name: "Prisma", kind: "database", re: /^(@prisma\/client)$/, orm: true },
  { id: "drizzle", name: "Drizzle", kind: "database", re: /^drizzle-orm$/, orm: true },
  {
    id: "sqlalchemy",
    name: "SQLAlchemy",
    kind: "database",
    re: /^(sqlalchemy|sqlmodel)$/,
    orm: true,
  },
  { id: "gorm", name: "GORM", kind: "database", re: /^gorm\.io\/gorm$/, orm: true },
  { id: "supabase", name: "Supabase", kind: "database", re: /^(@supabase\/[\w-]+|supabase)$/ },
  {
    id: "firebase",
    name: "Firebase",
    kind: "database",
    re: /^(firebase|firebase-admin|@firebase\/[\w-]+|firebase_admin)$/,
  },
  {
    id: "redis",
    name: "Redis",
    kind: "cache",
    re: /^(redis|ioredis|@upstash\/redis|github\.com\/(go-redis\/redis|redis\/go-redis)(\/v\d+)?)$/,
    image: /^(redis|valkey)/,
  },
  {
    id: "elastic",
    name: "Elasticsearch",
    kind: "database",
    re: /^(@elastic\/elasticsearch|elasticsearch)$/,
    image: /^(elasticsearch|opensearch)/,
  },
  {
    id: "stripe",
    name: "Stripe",
    kind: "payments",
    re: /^(stripe|@stripe\/[\w-]+|github\.com\/stripe\/stripe-go)$/,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    kind: "model",
    re: /^(@anthropic-ai\/sdk|anthropic|@ai-sdk\/anthropic)$/,
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "model",
    re: /^(openai|@ai-sdk\/openai|github\.com\/sashabaranov\/go-openai)$/,
  },
  {
    id: "gemini",
    name: "Gemini",
    kind: "model",
    re: /^(@google\/generative-ai|@google\/genai|google)$/,
  },
  {
    id: "aws",
    name: "AWS",
    kind: "storage",
    re: /^(@aws-sdk\/[\w-]+|aws-sdk|boto3|botocore|github\.com\/aws\/aws-sdk-go(-v2)?)$/,
    image: /^(minio|localstack)/,
  },
  {
    id: "gcs",
    name: "Google Cloud",
    kind: "storage",
    re: /^(@google-cloud\/[\w-]+|cloud\.google\.com\/go)$/,
  },
  {
    id: "email",
    name: "Email",
    kind: "email",
    re: /^(nodemailer|resend|@sendgrid\/mail|postmark|mailgun\.js|sendgrid|smtplib)$/,
  },
  { id: "twilio", name: "Twilio", kind: "messages", re: /^twilio$/ },
  { id: "slack", name: "Slack", kind: "messages", re: /^(@slack\/[\w-]+|slack_sdk|slack_bolt)$/ },
  {
    id: "kafka",
    name: "Kafka",
    kind: "queue",
    re: /^(kafkajs|kafka|confluent_kafka|github\.com\/segmentio\/kafka-go)$/,
    image: /kafka/,
  },
  {
    id: "rabbitmq",
    name: "RabbitMQ",
    kind: "queue",
    re: /^(amqplib|pika|aio_pika)$/,
    image: /^rabbitmq/,
  },
  {
    id: "jobs",
    name: "Job queue",
    kind: "queue",
    re: /^(bullmq|bull|bee-queue|celery|rq|dramatiq|@trigger\.dev\/sdk|inngest)$/,
  },
  { id: "github", name: "GitHub", kind: "api", re: /^(@octokit\/[\w-]+|octokit|github)$/ },
  {
    id: "auth",
    name: "Sign-in",
    kind: "auth",
    re: /^(next-auth|@auth\/[\w-]+|@clerk\/[\w-]+|passport|auth0|@auth0\/[\w-]+|better-auth|lucia)$/,
  },
  {
    id: "sentry",
    name: "Sentry",
    kind: "monitoring",
    re: /^(@sentry\/[\w-]+|sentry_sdk|github\.com\/getsentry\/sentry-go)$/,
  },
];

const FRAMEWORKS: [string, RegExp][] = [
  ["Next.js", /^next$/],
  ["React", /^react$/],
  ["React Native", /^react-native$/],
  ["Vue", /^vue$/],
  ["Nuxt", /^nuxt$/],
  ["SvelteKit", /^@sveltejs\/kit$/],
  ["Svelte", /^svelte$/],
  ["Angular", /^@angular\/core$/],
  ["Solid", /^solid-js$/],
  ["Electron", /^electron$/],
  ["Express", /^express$/],
  ["Fastify", /^fastify$/],
  ["Hono", /^hono$/],
  ["Koa", /^koa$/],
  ["NestJS", /^@nestjs\/core$/],
  ["tRPC", /^@trpc\/server$/],
  ["Flask", /^flask$/],
  ["FastAPI", /^fastapi$/],
  ["Django", /^django$/],
  ["Gin", /^github\.com\/gin-gonic\/gin$/],
  ["Echo", /^github\.com\/labstack\/echo/],
  ["Fiber", /^github\.com\/gofiber\/fiber/],
  ["Spring", /^org\.springframework$/],
  ["Laravel", /^illuminate\\/i],
  ["Rails", /^rails$/],
  ["Actix", /^actix_web$/],
  ["Axum", /^axum$/],
  ["Tauri", /^tauri$/],
  ["PyTorch", /^torch$/],
  ["TensorFlow", /^tensorflow$/],
];

const LANG_ORDER: CodeLang[] = [
  "ts",
  "js",
  "py",
  "go",
  "rust",
  "java",
  "kotlin",
  "rb",
  "php",
  "csharp",
  "swift",
  "vue",
  "svelte",
];

// ─── The map ────────────────────────────────────────────────────────────────

const ENTRY_FILE =
  /(^|\/)(main\.(go|rs|py|ts|js|kt|java|swift)|cli\.\w+|server\.\w+|app\.py|manage\.py|__main__\.py|wsgi\.py|asgi\.py|Program\.cs|index\.html)$/;

function nameOf(g: Group, npmName: string | undefined, rootName: string | null): string {
  if (g.setup) return "Setup";
  if (npmName) return humanize(npmName.split("/").pop()!);
  if (g.file) return humanize(g.dir.split("/").pop()!);
  const segs = g.dir.split("/").filter(Boolean);
  if (!segs.length) return g.lumped ? "Other" : rootName ? humanize(rootName) : "Top level";
  // `web/src` is the web app: a wrapper folder takes its parent's name.
  let i = segs.length - 1;
  while (i >= 0 && NAME_WRAPPERS.has(segs[i]!.toLowerCase())) i--;
  if (i >= 0) return humanize(segs[i]!);
  const last = segs[segs.length - 1]!;
  return /^(src|sources?|main)$/i.test(last)
    ? rootName
      ? humanize(rootName)
      : "Main"
    : humanize(last);
}

const slug = (s: string) => s.replace(/[^\w./-]+/g, "-");

/** Draw the code map of an indexed repo. Reads its manifests; the code is already read. */
export async function buildCodeMap(root: string, index: CodeIndex): Promise<CodeMap> {
  const source = index.files.filter((f) => f.lang !== "env");
  const code = source.filter((f) => !f.test);
  const m = await readManifests(root, index.paths);
  const resolve = makeResolver(source, m);
  const groups = groupFiles(code);

  const partOf = new Map<string, number>();
  groups.forEach((g, i) => g.files.forEach((f) => partOf.set(f.path, i)));
  const routesByFile = new Map<string, number>();
  for (const r of index.routes)
    routesByFile.set(r.anchor.path, (routesByFile.get(r.anchor.path) ?? 0) + 1);

  // Who imports what: files, the links between parts, and outside packages.
  const users = new Map<string, Set<string>>();
  const linkMap = new Map<string, CodeLink>();
  const pkgUse = new Map<string, { part: number; path: string; line: number }[]>();
  for (const f of source) {
    const from = partOf.get(f.path);
    for (const imp of f.imports ?? []) {
      const r = resolve(f, imp.spec);
      if (!r) continue;
      if ("pkg" in r) {
        if (from === undefined) continue;
        const list = pkgUse.get(r.pkg) ?? [];
        list.push({ part: from, path: f.path, line: imp.line });
        pkgUse.set(r.pkg, list);
        continue;
      }
      if (r.file === f.path) continue;
      const set = users.get(r.file) ?? new Set();
      set.add(f.path);
      users.set(r.file, set);
      const to = partOf.get(r.file);
      if (from === undefined || to === undefined || from === to) continue;
      const key = `${from}>${to}`;
      const link = linkMap.get(key) ?? {
        from: String(from),
        to: String(to),
        count: 0,
        examples: [],
      };
      link.count++;
      if (link.examples.length < 3)
        link.examples.push({ path: f.path, line: imp.line, target: r.file });
      linkMap.set(key, link);
    }
  }

  const entrySet = new Set<string>();
  for (const pkg of m.npm.values()) {
    for (const b of pkg.bin)
      entrySet.add(b.replace(/^(.*\/)?dist\//, "$1src/").replace(/\.js$/, ".ts"));
  }
  for (const f of code) if (ENTRY_FILE.test(f.path)) entrySet.add(f.path);

  const ids = groups.map(
    (g) => `code:${slug(g.setup ? ".setup" : g.shallow ? `${g.dir || "."}/.` : g.dir || ".")}`,
  );
  const rootName =
    m.npm.get("")?.name ??
    m.goModules
      .find((g) => g.dir === "")
      ?.module.split("/")
      .filter((x) => !/^v\d+$/.test(x))
      .pop() ??
    m.crates.find((c) => c.dir === "")?.name ??
    null;
  /** The package a folder is, or is the source folder of: packages/ui/src is @shop/ui. */
  const pkgOf = (g: Group) => {
    if (g.file || g.shallow || g.setup) return undefined;
    for (let d = g.dir; d; d = dirOf(d)) {
      const name = m.npm.get(d)?.name;
      if (name) return name;
      if (!NAME_WRAPPERS.has(d.split("/").pop()!.toLowerCase())) return undefined;
    }
    return undefined;
  };
  const names = groups.map((g) => nameOf(g, pkgOf(g), rootName));
  // Two parts with one name are told apart by the folder above: Legacy app, Frontend hooks.
  for (const n of new Set(names)) {
    const same = names.flatMap((x, i) => (x === n ? [i] : []));
    if (same.length < 2) continue;
    for (const i of same) {
      const g = groups[i]!;
      if (g.shallow || g.setup) continue;
      const segs = g.dir.split("/").filter(Boolean);
      const last = segs.pop();
      const above = segs.reverse().find((x) => !NAME_WRAPPERS.has(x.toLowerCase()));
      if (!last || !above) continue;
      const named = humanize(above);
      names[i] =
        named.toLowerCase() === n.toLowerCase()
          ? `${named} ${humanize(last).toLowerCase()}`
          : `${named} ${n.toLowerCase()}`;
    }
  }

  const parts: CodePart[] = groups.map((g, i) => {
    const files = g.files.map((f) => f.path).sort();
    const langs = new Map<CodeLang, number>();
    for (const f of g.files) langs.set(f.lang, (langs.get(f.lang) ?? 0) + 1);
    const routes = files.reduce((n, p) => n + (routesByFile.get(p) ?? 0), 0);
    const entries = files.filter((p) => entrySet.has(p));
    const key = g.files
      .map((f) => ({ path: f.path, users: users.get(f.path)?.size ?? 0, lines: f.lines }))
      .sort((a, b) => b.users - a.users || b.lines - a.lines)
      .slice(0, 4)
      .map(({ path: p, users: u }) => ({ path: p, users: u }));
    const pkg = pkgOf(g);
    return {
      id: ids[i]!,
      name: names[i]!,
      folder: g.dir,
      ...(g.shallow ? { shallow: true } : {}),
      ...(g.lumped ? { rest: true } : {}),
      kind: kindOf(g, routes, entries),
      files,
      lines: g.files.reduce((n, f) => n + f.lines, 0),
      langs: [...langs].map(([lang, n]) => ({ lang, files: n })).sort((a, b) => b.files - a.files),
      key,
      routes,
      entries,
      ...(pkg ? { pkg } : {}),
    };
  });

  const links = [...linkMap.values()]
    .map((l) => ({ ...l, from: ids[Number(l.from)]!, to: ids[Number(l.to)]! }))
    .sort((a, b) => b.count - a.count);

  const services: CodeService[] = [];
  for (const s of SERVICES) {
    const hits = [...pkgUse].filter(([pkg]) => s.re.test(pkg)).flatMap(([, uses]) => uses);
    const runs = s.image ? m.images.find((im) => s.image!.test(im.image))?.path : undefined;
    if (!hits.length && !runs) continue;
    const byPart = new Map<number, { part: string; path: string; line: number }>();
    for (const h of hits)
      if (!byPart.has(h.part))
        byPart.set(h.part, { part: ids[h.part]!, path: h.path, line: h.line });
    services.push({
      id: `svc:${s.id}`,
      name: s.name,
      kind: s.kind,
      users: [...byPart.values()],
      ...(runs ? { runs } : {}),
    });
  }

  // An ORM and the database it talks to are one thing on the map.
  const db = services.find(
    (x) => x.kind === "database" && !SERVICES.find((s) => `svc:${s.id}` === x.id)?.orm,
  );
  if (db) {
    for (const orm of services.filter((x) => SERVICES.find((s) => `svc:${s.id}` === x.id)?.orm)) {
      for (const u of orm.users) if (!db.users.some((d) => d.part === u.part)) db.users.push(u);
      db.via = orm.name;
      services.splice(services.indexOf(orm), 1);
    }
  }

  const frameworks = new Set<string>();
  const pkgs = [...pkgUse.keys(), ...[...m.npm.values()].flatMap((p) => p.deps)];
  for (const [name, re] of FRAMEWORKS) if (pkgs.some((p) => re.test(p))) frameworks.add(name);
  // React is part of Next.js and React Native; naming both says nothing more.
  if (frameworks.has("Next.js") || frameworks.has("React Native")) frameworks.delete("React");
  if (frameworks.has("SvelteKit")) frameworks.delete("Svelte");

  const langs = new Map<CodeLang, { files: number; lines: number }>();
  for (const f of code) {
    const l = langs.get(f.lang) ?? { files: 0, lines: 0 };
    l.files++;
    l.lines += f.lines;
    langs.set(f.lang, l);
  }

  return {
    files: code.length,
    lines: code.reduce((n, f) => n + f.lines, 0),
    tests: source.length - code.length,
    langs: [...langs]
      .map(([lang, v]) => ({ lang, ...v }))
      .sort((a, b) => b.lines - a.lines || LANG_ORDER.indexOf(a.lang) - LANG_ORDER.indexOf(b.lang)),
    frameworks: [...frameworks],
    parts,
    links,
    services,
  };
}
