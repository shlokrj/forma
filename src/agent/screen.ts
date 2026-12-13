/**
 * What the person has on screen when they ask Amro (decision 030): the page sends where it is, and
 * this turns it into something to answer about. Only ids and paths come from the page; every name,
 * summary and line is looked up here, in the project as Forma read it.
 */
import type { CodeMap, CodePart, CodeService, PartKind } from "../code/map.js";
import type { Entity } from "../model/types.js";
import type { QueryContext } from "../query/index.js";
import type { ScanResult } from "../scan.js";

export const SCREEN_VIEWS = [
  "overview",
  "docs",
  "features",
  "architecture",
  "timeline",
  "checks",
  "ask",
] as const;
export type ScreenView = (typeof SCREEN_VIEWS)[number];

/** Where the page is, as it sends it. */
export interface Screen {
  view: ScreenView;
  /** The architecture read from the docs or from the code. */
  from?: "docs" | "code";
  /** The architecture as a map, or one part up close. */
  mode?: "map" | "close";
  /** The selected part, feature, milestone or check group. */
  entity?: string;
  /** A doc or source file open beside the view, and the line it shows. */
  doc?: string;
  line?: number;
}

/** What is on screen, looked up. */
export type Subject =
  | { kind: "part"; part: CodePart; map: CodeMap }
  | { kind: "service"; service: CodeService; map: CodeMap }
  | { kind: "entity"; entity: Entity }
  | { kind: "file"; path: string; line?: number; isDoc: boolean };

export interface Seen {
  screen: Screen;
  /** "the architecture map, read from the code" */
  place: string;
  subject: Subject | null;
  /** The subject's name, or the place's when nothing is picked. */
  name: string;
}

const str = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() && v.length <= max ? v.trim() : undefined;

/** The page's screen, checked: anything unexpected is dropped rather than refused. */
export function parseScreen(raw: unknown): Screen | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const view = SCREEN_VIEWS.find((v) => v === r.view);
  if (!view) return null;
  const out: Screen = { view };
  if (r.from === "docs" || r.from === "code") out.from = r.from;
  if (r.mode === "map" || r.mode === "close") out.mode = r.mode;
  const entity = str(r.entity, 400);
  if (entity) out.entity = entity;
  const doc = str(r.doc, 1000);
  if (doc) out.doc = doc;
  if (doc && typeof r.line === "number" && Number.isInteger(r.line) && r.line > 0)
    out.line = r.line;
  return out;
}

const PLACES: Record<ScreenView, string> = {
  overview: "the project's overview",
  docs: "the map of the docs",
  features: "the list of features",
  architecture: "the architecture",
  timeline: "the timeline of milestones",
  checks: "the checks, where the docs and code disagree",
  ask: "the page for asking about the project",
};

function placeOf(s: Screen): string {
  if (s.view !== "architecture") return PLACES[s.view];
  const read = s.from === "code" ? ", read from the code" : ", read from the docs";
  return s.mode === "close"
    ? `one part of the architecture up close${read}`
    : `the architecture map${read}`;
}

/** Look up what the screen shows. */
export function see(screen: Screen, scan: ScanResult, cx: QueryContext, map: CodeMap): Seen {
  const place = placeOf(screen);
  let subject: Subject | null = null;
  const id = screen.entity;
  if (id) {
    const part = map.parts.find((p) => p.id === id);
    const service = map.services.find((s) => s.id === id);
    const entity = cx.byId.get(id);
    if (part) subject = { kind: "part", part, map };
    else if (service) subject = { kind: "service", service, map };
    else if (entity) subject = { kind: "entity", entity };
  }
  // A file open beside the view is what the person is reading, more than what is picked behind it.
  if (screen.doc) {
    const isDoc = scan.docs.some((d) => d.path === screen.doc);
    if (isDoc || scan.code.paths.includes(screen.doc)) {
      subject = {
        kind: "file",
        path: screen.doc,
        isDoc,
        ...(screen.line ? { line: screen.line } : {}),
      };
    }
  }
  return { screen, place, subject, name: subject ? nameOf(subject) : place };
}

export function nameOf(s: Subject): string {
  switch (s.kind) {
    case "part":
      return s.part.title ?? s.part.name;
    case "service":
      return s.service.name;
    case "entity":
      return s.entity.name;
    case "file":
      return s.path;
  }
}

/** Does the question point at the screen ("explain this", "what am I looking at") rather than name something? */
export function pointsAtScreen(question: string): boolean {
  const q = question.toLowerCase();
  return (
    /\b(this|these|here|it|its|screen|page|part|card|one)\b/.test(q) ||
    /^\s*(explain|summari[sz]e|simplify|eli5|tl;?dr|what does it do)\b/.test(q)
  );
}

/** "In simple terms": the person wants plain words, not more detail. */
export const wantsSimple = (question: string) =>
  /\b(simple|simply|plain|eli5|like i'?m|beginner|non-?technical|layman|easy|in short|tl;?dr)\b/i.test(
    question,
  );

const KIND_WORDS: Record<PartKind, { what: string; plain: string }> = {
  web: { what: "web app", plain: "draws the pages people see and click" },
  server: { what: "server", plain: "answers the requests the app sends" },
  data: { what: "data layer", plain: "stores and loads the project's data" },
  cli: { what: "command line tool", plain: "runs the commands you type in a terminal" },
  worker: { what: "background worker", plain: "does slow jobs in the background" },
  shared: { what: "shared code", plain: "holds code the other parts all use" },
  config: { what: "setup", plain: "holds the settings for building, testing and running it" },
  infra: { what: "infrastructure", plain: "sets up the machines and services it runs on" },
  module: { what: "module", plain: "has one job of its own in the code" },
};

const LANG_NAMES: Record<string, string> = {
  ts: "TypeScript",
  js: "JavaScript",
  py: "Python",
  go: "Go",
  php: "PHP",
  rb: "Ruby",
  java: "Java",
  kotlin: "Kotlin",
  rust: "Rust",
  csharp: "C#",
  swift: "Swift",
  vue: "Vue",
  svelte: "Svelte",
};

/** One of several modules; the one web app. */
const article = (k: PartKind) => (k === "module" || k === "shared" ? "a" : "the");
/** "A, B and C", or "A, B, C, D and 3 more" when there are many. */
const listing = (xs: string[], max = 5) => {
  const shown = xs.length > max ? [...xs.slice(0, max - 1), `${xs.length - max + 1} more`] : xs;
  return shown.length <= 1
    ? (shown[0] ?? "")
    : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};
const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const cite = (p: string, line: number) => `[${p}:${line}]`;

function partName(map: CodeMap, id: string): string | null {
  const p = map.parts.find((x) => x.id === id);
  if (p) return p.title ?? p.name;
  return map.services.find((s) => s.id === id)?.name ?? null;
}

/** A part of the code, from what Forma read of it: what it is, its size, what it uses and who uses it. */
export function explainPart(part: CodePart, map: CodeMap, simple: boolean): string {
  const name = part.title ?? part.name;
  const kind = KIND_WORDS[part.kind];
  const where = part.folder
    ? `\`${part.folder}${part.shallow ? "" : "/"}\``
    : "the top of the repo";
  const langs = part.langs
    .slice(0, 2)
    .map((l) => LANG_NAMES[l.lang] ?? l.lang)
    .join(" and ");
  const out: string[] = [];
  out.push(
    part.summary
      ? `**${name}**: ${part.summary.trim().replace(/\.?$/, ".")}`
      : `**${name}** is ${article(part.kind)} ${kind.what} of the project: it ${kind.plain}.`,
  );
  if (simple && part.summary)
    out.push(`Put simply, it's ${article(part.kind)} ${kind.what}: it ${kind.plain}.`);
  out.push(
    `It lives in ${where}: ${plural(part.files.length, "file")} and ${plural(part.lines, "line")}${langs ? ` of ${langs}` : ""}.`,
  );

  const uses = map.links.filter((l) => l.from === part.id);
  const usedBy = map.links.filter((l) => l.to === part.id);
  const services = map.services.filter((s) => s.users.some((u) => u.part === part.id));
  const rel: string[] = [];
  if (uses.length) {
    const first = uses[0]!.examples[0];
    const names = uses.map((l) => `**${partName(map, l.to)}**`).filter(Boolean);
    rel.push(`It uses ${listing(names)}${first ? ` ${cite(first.path, first.line)}` : ""}.`);
  }
  if (services.length) {
    const s = services[0]!;
    const at = s.users.find((u) => u.part === part.id)!;
    rel.push(
      `It talks to ${listing(services.map((x) => `**${x.name}**`))} ${cite(at.path, at.line)}.`,
    );
  }
  if (usedBy.length) {
    const names = usedBy.map((l) => `**${partName(map, l.from)}**`);
    rel.push(`${listing(names)} ${usedBy.length === 1 ? "uses" : "use"} it.`);
  } else if (part.kind !== "config") {
    rel.push(
      simple ? "No other part of the code relies on it." : "Nothing else in the code imports it.",
    );
  }
  if (rel.length) out.push(rel.join(" "));

  const start = [
    ...part.entries.map((p) => ({ path: p, why: "where it starts" })),
    ...part.key
      .filter((k) => !part.entries.includes(k.path))
      .map((k) => ({
        path: k.path,
        why: `${plural(k.users, "file")} ${k.users === 1 ? "imports" : "import"} it`,
      })),
  ].slice(0, 3);
  if (start.length) {
    out.push(
      `Files to start with:\n${start.map((f) => `- \`${f.path}\`, ${f.why} ${cite(f.path, 1)}`).join("\n")}`,
    );
  }
  if (part.routes) {
    out.push(`It answers ${plural(part.routes, "route")}.`);
  }
  return out.join("\n\n");
}

/** A service the code talks to: what it is and who uses it. */
export function explainService(service: CodeService, map: CodeMap): string {
  const users = service.users.map((u) => partName(map, u.part)).filter((x): x is string => !!x);
  const first = service.users[0];
  const what: Record<CodeService["kind"], string> = {
    database: "a database: where the project keeps its data",
    cache: "a cache: quick memory for things asked often",
    queue: "a queue: a line of jobs waiting to be done",
    payments: "a payments service",
    model: "an AI model the code calls",
    email: "an email service",
    auth: "a sign-in service",
    storage: "file storage",
    messages: "a messaging service: texts or chat",
    monitoring: "a monitoring service: it watches for errors",
    api: "an outside API the code calls",
  };
  const out = [
    `**${service.name}** is ${what[service.kind]}.${first ? ` ${cite(first.path, first.line)}` : ""}`,
  ];
  if (service.via) out.push(`The code reaches it through ${service.via}.`);
  if (users.length)
    out.push(`${listing(users.map((u) => `**${u}**`))} ${users.length === 1 ? "uses" : "use"} it.`);
  if (service.runs) out.push(`\`${service.runs}\` runs it ${cite(service.runs, 1)}.`);
  return out.join(" ");
}

/** What the model is told about the screen, before the question. */
export function screenBrief(seen: Seen, scan: ScanResult, cx: QueryContext): string {
  const lines = [`They are looking at ${seen.place}.`];
  const s = seen.subject;
  if (s?.kind === "part") {
    const p = s.part;
    const uses = s.map.links.filter((l) => l.from === p.id).map((l) => partName(s.map, l.to));
    const usedBy = s.map.links.filter((l) => l.to === p.id).map((l) => partName(s.map, l.from));
    lines.push(
      `Picked: the code part "${p.title ?? p.name}" (${KIND_WORDS[p.kind].what}), the folder ${p.folder || "(top level)"}${p.shallow ? " (its own files only)" : ""}, ${p.files.length} files, ${p.lines} lines.`,
    );
    if (p.summary) lines.push(`What a model said it does: ${p.summary}`);
    if (uses.length) lines.push(`It imports: ${uses.join(", ")}.`);
    if (usedBy.length) lines.push(`Imported by: ${usedBy.join(", ")}.`);
    const files = [...p.entries, ...p.key.map((k) => k.path)];
    if (files.length) lines.push(`Its main files: ${[...new Set(files)].slice(0, 6).join(", ")}.`);
  } else if (s?.kind === "service") {
    const users = s.service.users.map((u) => `${partName(s.map, u.part)} (${u.path}:${u.line})`);
    lines.push(
      `Picked: the outside service "${s.service.name}" (${s.service.kind}), used by ${users.join(", ")}.`,
    );
  } else if (s?.kind === "entity") {
    const e = s.entity;
    const at = e.sources[0]?.anchor;
    lines.push(
      `Picked: the ${e.type} "${e.name}"${at ? `, described at ${at.path}:${at.startLine}` : ""}.`,
    );
    const out = (cx.out.get(e.id) ?? []).map((r) => cx.byId.get(r.target)?.name).filter(Boolean);
    const inc = (cx.in.get(e.id) ?? []).map((r) => cx.byId.get(r.source)?.name).filter(Boolean);
    if (out.length) lines.push(`It connects to: ${[...new Set(out)].slice(0, 10).join(", ")}.`);
    if (inc.length) lines.push(`Connected from: ${[...new Set(inc)].slice(0, 10).join(", ")}.`);
  } else if (s?.kind === "file") {
    lines.push(
      `Open beside the view: the ${s.isDoc ? "doc" : "source file"} ${s.path}${s.line ? `, at line ${s.line}` : ""}.`,
    );
  } else {
    lines.push("Nothing on it is picked.");
  }
  void scan;
  return lines.join("\n");
}
