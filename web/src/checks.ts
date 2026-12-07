import type { Finding, VerifyStatus } from "./api";
import { linked, type ModelIndex } from "./model";

/** Findings that need someone to look: the docs and the code (or two docs) disagree. */
export const isAlert = (f: Finding) =>
  f.status === "contradicted" || f.status === "missing" || f.status === "stale";

export interface CheckGroup {
  id: string;
  title: string;
  /** One line under the title: what these findings mean and what to do. */
  note: string;
  findings: Finding[];
}

const GROUPS: (Omit<CheckGroup, "findings"> & { match: (f: Finding) => boolean })[] = [
  {
    id: "code-values",
    title: "Docs and code disagree",
    note: "A value the docs state is set differently in the code. Fix whichever is wrong.",
    match: (f) => f.kind === "value-vs-code" && f.status === "contradicted",
  },
  {
    id: "doc-values",
    title: "Docs disagree with each other",
    note: "Two docs give the same setting different values.",
    match: (f) => f.kind === "value-vs-docs",
  },
  {
    id: "missing-files",
    title: "Done, but the files are missing",
    note: "Ticked tasks name files that are not in the code. They may have been renamed, moved or never written.",
    match: (f) => f.kind === "path" && f.status === "missing",
  },
  {
    id: "stale-mentions",
    title: "Docs mention files that are gone",
    note: "Docs describe files that are not in the code any more.",
    match: (f) => f.kind === "path" && f.status === "stale",
  },
  {
    id: "confirmed-values",
    title: "Values the code confirms",
    note: "Values the docs state that the code sets the same way.",
    match: (f) => f.kind === "value-vs-code" && f.status === "verified",
  },
];

/** Findings sorted into the groups the Checks view lists, alerts first. Empty groups are left out. */
export function checkGroups(findings: Finding[]): CheckGroup[] {
  return GROUPS.map(({ match, ...g }) => ({ ...g, findings: findings.filter(match) })).filter(
    (g) => g.findings.length > 0,
  );
}

/** A group's findings by doc, docs in path order and findings in line order. */
export function byDoc(findings: Finding[]): [string, Finding[]][] {
  const m = new Map<string, Finding[]>();
  for (const f of findings) {
    const list = m.get(f.claim.anchor.path) ?? [];
    list.push(f);
    m.set(f.claim.anchor.path, list);
  }
  for (const list of m.values())
    list.sort((a, b) => a.claim.anchor.startLine - b.claim.anchor.startLine);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** The feature an entity belongs to: itself, its requirement's feature, or what its task tracks. */
export function featureOf(ix: ModelIndex, id: string, depth = 0): string | null {
  const e = ix.byId.get(id);
  if (!e || depth > 3) return null;
  if (e.type === "feature") return e.id;
  const up = linked(ix, id, ["part_of", "tracks"], "out");
  for (const next of up) {
    const f = featureOf(ix, next.id, depth + 1);
    if (f) return f;
  }
  return null;
}

export const lineKey = (a: { path: string; startLine: number }) => `${a.path}:${a.startLine}`;

export interface FindingIndex {
  /** Findings about one entity, most important first. */
  byEntity: Map<string, Finding[]>;
  /** Alerts about a feature or anything in it. */
  alertsByFeature: Map<string, Finding[]>;
  /** Value checks by the doc line they checked (`docs/spec.md:23`), most important first. */
  valuesByLine: Map<string, Finding[]>;
  alerts: Finding[];
}

const RANK: Record<VerifyStatus, number> = {
  contradicted: 0,
  missing: 1,
  stale: 2,
  partial: 3,
  verified: 4,
};

export function indexFindings(ix: ModelIndex, findings: Finding[]): FindingIndex {
  const byEntity = new Map<string, Finding[]>();
  const alertsByFeature = new Map<string, Finding[]>();
  const alerts: Finding[] = [];
  const valuesByLine = new Map<string, Finding[]>();
  for (const f of findings) {
    if (isAlert(f)) alerts.push(f);
    if (f.kind === "value-vs-code" || f.kind === "value-vs-docs") {
      const key = lineKey(f.claim.anchor);
      valuesByLine.set(key, [...(valuesByLine.get(key) ?? []), f]);
    }
    const id = f.claim.entityId;
    if (!id) continue;
    const list = byEntity.get(id) ?? [];
    list.push(f);
    byEntity.set(id, list);
    if (!isAlert(f)) continue;
    const feature = featureOf(ix, id);
    if (!feature) continue;
    const fl = alertsByFeature.get(feature) ?? [];
    fl.push(f);
    alertsByFeature.set(feature, fl);
  }
  for (const list of [...byEntity.values(), ...valuesByLine.values()]) {
    list.sort((a, b) => RANK[a.status] - RANK[b.status]);
  }
  return { byEntity, alertsByFeature, valuesByLine, alerts };
}

/** Short words for a status, as a mark next to a requirement or task. */
export const VERIFY_LABELS: Record<VerifyStatus, string> = {
  verified: "Found in code",
  partial: "Partly in code",
  missing: "Missing in code",
  contradicted: "Code disagrees",
  stale: "Out of date",
};
