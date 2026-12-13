import type { Entity, EntitySource, ProjectModel, Relation } from "./api";
import type { CodeMap, CodePart, CodeService } from "../../src/code/map";

export type { CodeMap, CodePart, CodeService };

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
export const langName = (lang: string) => LANG_NAMES[lang] ?? lang;

const SERVICE_KIND: Record<string, string> = {
  database: "a database",
  cache: "a cache",
  payments: "payments",
  model: "an AI model",
  storage: "file storage",
  email: "email",
  messages: "messages",
  queue: "a queue",
  auth: "sign-in",
  monitoring: "error tracking",
  api: "an outside API",
};
export const serviceKind = (kind: string) => SERVICE_KIND[kind] ?? kind;

const at = (path: string, line: number, evidence: string): EntitySource => ({
  anchor: { path, startLine: line, endLine: line },
  sectionId: null,
  evidence,
});

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

function partEntity(p: CodePart, by: string | undefined): Entity {
  const entries = p.entries.slice(0, 2).map((e) => at(e, 1, "where a program starts"));
  const key = p.key
    .filter((k) => !p.entries.includes(k.path))
    .map((k) =>
      at(k.path, 1, k.users ? `imported by ${plural(k.users, "file")}` : "one of its files"),
    );
  return {
    id: p.id,
    type: "component",
    name: p.title ?? p.name,
    // The folder's name stays findable once a model has named the part.
    aliases: p.title && p.title !== p.name ? [p.name] : [],
    confidence: 1,
    sources: [
      ...[...entries, ...key].slice(0, 4),
      // How ModelSummary knows whose words the summary is.
      ...(p.summary && by ? [at(p.key[0]?.path ?? p.files[0]!, 1, `read as a part by ${by}`)] : []),
    ],
    status: "unknown",
    attrs: {
      origin: "code",
      kind: p.kind,
      folder: p.folder,
      ...(p.shallow ? { shallow: "1" } : {}),
      ...(p.rest ? { rest: "1" } : {}),
      files: String(p.files.length),
      lines: String(p.lines),
      langs: p.langs.map((l) => l.lang).join(","),
      routes: String(p.routes),
      ...(p.pkg ? { pkg: p.pkg } : {}),
      ...(p.summary ? { summary: p.summary } : {}),
    },
    facts: [],
    items: [],
  };
}

function serviceEntity(s: CodeService): Entity {
  return {
    id: s.id,
    type: "component",
    name: s.name,
    aliases: [],
    confidence: 1,
    sources: [
      ...(s.runs ? [at(s.runs, 1, "runs it")] : []),
      ...s.users.map((u) => at(u.path, u.line, "imports it")),
    ].slice(0, 4),
    status: "unknown",
    attrs: {
      origin: "code",
      kind: "service",
      service: s.kind,
      ...(s.via ? { via: s.via } : {}),
      ...(s.runs ? { runs: s.runs } : {}),
    },
    facts: [],
    items: [],
  };
}

/**
 * The code map as a project model, so the architecture view draws it as it draws the docs: parts
 * and services as components, imports as "uses" (decision 028).
 */
export function codeModel(map: CodeMap): ProjectModel {
  const relations: Relation[] = map.links.map((l) => ({
    id: `imports:${l.from}>${l.to}`,
    type: "depends_on",
    source: l.from,
    target: l.to,
    confidence: 1,
    sources: l.examples.map((x) => at(x.path, x.line, `imports ${x.target}`)),
  }));
  for (const s of map.services) {
    for (const u of s.users) {
      relations.push({
        id: `uses:${u.part}>${s.id}`,
        type: "depends_on",
        source: u.part,
        target: s.id,
        confidence: 1,
        sources: [at(u.path, u.line, `imports ${s.via ?? s.name}`)],
      });
    }
  }
  return {
    entities: [
      ...map.parts.map((p) => partEntity(p, map.describedBy)),
      ...map.services.map(serviceEntity),
    ],
    relations,
    tokens: [],
  };
}

/** One line under a code part's name. */
export function codeSummary(e: Entity): string {
  if (e.attrs.kind === "service") {
    return e.attrs.via ? `Through ${e.attrs.via}` : `For ${serviceKind(e.attrs.service ?? "")}`;
  }
  const files = Number(e.attrs.files ?? 0);
  const lines = Number(e.attrs.lines ?? 0);
  return `${plural(files, "file")}, ${plural(lines, "line")}`;
}

/** "TypeScript and Python", the languages most of the code is in. */
export function stackLine(map: CodeMap): string {
  const total = map.lines || 1;
  const langs = map.langs.filter((l, i) => i === 0 || l.lines / total >= 0.08).slice(0, 3);
  return listOf(langs.map((l) => langName(l.lang)));
}

export function listOf(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
