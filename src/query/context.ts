import type { DocGraph } from "../graph/docgraph.js";
import type { Entity, ProjectModel, Relation } from "../model/types.js";
import type { SourceAnchor } from "../parse/types.js";
import type { Finding, Verification, VerifyStatus } from "../verify/types.js";
import type { AnswerGroup, AnswerItem } from "./types.js";

/** What queries read: the parts of a scan they need. */
export interface QuerySource {
  model: ProjectModel;
  verification: Verification;
  graph: DocGraph;
  /** Every file path in the repo, for questions about source files. */
  codePaths: string[];
}

export interface QueryContext extends QuerySource {
  byId: Map<string, Entity>;
  out: Map<string, Relation[]>;
  in: Map<string, Relation[]>;
  /** Findings about each entity, most important first. */
  findings: Map<string, Finding[]>;
  docTitles: Map<string, string>;
  codePathSet: Set<string>;
}

const RANK: Record<VerifyStatus, number> = {
  contradicted: 0,
  missing: 1,
  stale: 2,
  partial: 3,
  verified: 4,
};

/** A query context for a scan result. */
export function contextOf(scan: Omit<QuerySource, "codePaths"> & { code: { paths: string[] } }) {
  return queryContext({
    model: scan.model,
    verification: scan.verification,
    graph: scan.graph,
    codePaths: scan.code.paths,
  });
}

/** Indexes a scan for queries. Cheap enough to do once per scan. */
export function queryContext(src: QuerySource): QueryContext {
  const byId = new Map(src.model.entities.map((e) => [e.id, e]));
  const out = new Map<string, Relation[]>();
  const inc = new Map<string, Relation[]>();
  for (const r of src.model.relations) {
    if (!byId.has(r.source) || !byId.has(r.target)) continue;
    out.set(r.source, [...(out.get(r.source) ?? []), r]);
    inc.set(r.target, [...(inc.get(r.target) ?? []), r]);
  }
  const findings = new Map<string, Finding[]>();
  for (const f of src.verification.findings) {
    const id = f.claim.entityId;
    if (!id) continue;
    findings.set(id, [...(findings.get(id) ?? []), f]);
  }
  for (const list of findings.values()) list.sort((a, b) => RANK[a.status] - RANK[b.status]);
  const docTitles = new Map<string, string>();
  for (const n of src.graph.nodes) if (n.type === "doc") docTitles.set(n.path, n.title);
  return {
    ...src,
    byId,
    out,
    in: inc,
    findings,
    docTitles,
    codePathSet: new Set(src.codePaths),
  };
}

/** Entity names as written, with a capital first letter on an ordinary lower-case first word. */
export function displayName(e: Entity): string {
  const name = e.name.replace(/\s+/g, " ").trim();
  const first = name.split(" ", 1)[0] ?? "";
  if (!/^[a-z]+$/.test(first)) return name;
  return name[0]!.toUpperCase() + name.slice(1);
}

/**
 * What a numbered milestone goes by: "Phase 6" for "Phase 6: explain the project", "v2" for
 * "v2 - sharing". Null when the name has no such label.
 */
export function shortLabel(e: Entity): string | null {
  if (e.type !== "milestone") return null;
  const m = /^((?:[A-Za-z]+ ?)?v?\d+(?:\.\d+)*[a-z]?)\s*(?::|\s[-–—])\s*\S/.exec(e.name.trim());
  return m ? m[1]!.trim() : null;
}

/** An entity as an answer item, citing where the docs define it. */
export function entityItem(
  cx: QueryContext,
  e: Entity,
  why: string,
  depth: number,
  extraCite: SourceAnchor[] = [],
): AnswerItem {
  const check = cx.findings.get(e.id)?.[0]?.status;
  return {
    ref: { kind: "entity", id: e.id },
    label: displayName(e),
    type: e.type,
    status: e.status,
    ...(check ? { check } : {}),
    why,
    depth,
    cite: dedupeAnchors([...(e.sources[0] ? [e.sources[0].anchor] : []), ...extraCite]),
  };
}

export function dedupeAnchors(anchors: SourceAnchor[]): SourceAnchor[] {
  const seen = new Set<string>();
  return anchors.filter((a) => {
    const k = `${a.path}:${a.startLine}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Answers list at most this many items a group; the total is kept. */
export const GROUP_LIMIT = 60;

export function group(id: string, title: string, items: AnswerItem[]): AnswerGroup {
  return { id, title, items: items.slice(0, GROUP_LIMIT), total: items.length };
}

/** "Database", "Database and Mailer", "Database, Mailer and 3 more". */
export function listNames(names: string[], max = 3): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= max) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
