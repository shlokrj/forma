/** Docs against docs: two lines that give the same setting different amounts. */
import { measuresIn, objectsIn } from "./text.js";
import type { Claim, Finding } from "./types.js";

/**
 * How well two sets of concepts describe the same thing: they must share what is measured
 * (expiry, retries, …) and most of what it is measured on (session, login, …).
 */
export function sameSubject(a: string[], b: string[], minShared = 1): number {
  const ma = measuresIn(a);
  const mb = new Set(measuresIn(b));
  if (!ma.some((m) => mb.has(m))) return 0;
  const oa = objectsIn(a);
  const ob = new Set(objectsIn(b));
  const shared = oa.filter((o) => ob.has(o)).length;
  if (shared < minShared) return 0;
  return shared / Math.min(oa.length, ob.size);
}

/** Two amounts that differ by more than rounding. */
export const differs = (a: number, b: number) =>
  Math.abs(a - b) > 1e-9 && Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)) > 0.01;

const MIN_OVERLAP = 0.67;

/** Whether two claims could be about the same setting at all. */
function comparable(a: Claim, b: Claim): boolean {
  // Rows of one table are about different things.
  if (a.group && a.group === b.group) return false;
  // Each feature folder describes its own feature: its limits are its own.
  if (a.scope && b.scope && a.scope !== b.scope) return false;
  // A setting named by its key is only the same as the same key.
  if (a.key || b.key) return a.key?.toLowerCase() === b.key?.toLowerCase();
  return true;
}

const where = (c: Claim) => `${c.anchor.path}:${c.anchor.startLine}`;

const DATED = /\d{4}-\d{2}-\d{2}/;

/**
 * Two docs that are records of different days ("observation-2026-08-23.md" and
 * "observation-2026-10-14.md", or "runs/2026-08-23/report.md"): each states what it saw then, so
 * different numbers in them are not a disagreement.
 */
export function snapshots(a: string, b: string): boolean {
  const da = a.match(DATED)?.[0];
  const db = b.match(DATED)?.[0];
  return Boolean(da && db && da !== db);
}

/** One finding for each pair of claims that disagree. */
export function docConflicts(claims: Claim[]): Finding[] {
  const findings: Finding[] = [];
  const byMeasure = new Map<string, Claim[]>();
  for (const c of claims) {
    for (const m of measuresIn(c.concepts)) {
      const list = byMeasure.get(m) ?? [];
      list.push(c);
      byMeasure.set(m, list);
    }
  }
  const seen = new Set<string>();
  for (const group of byMeasure.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        const key = `${a.id}|${b.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (a.quantity.dim !== b.quantity.dim) continue;
        // "5 attempts" and "5 members" count different things.
        const [na, nb] = [a.quantity.noun, b.quantity.noun];
        if (na && nb && na !== nb) continue;
        if (a.anchor.path === b.anchor.path && a.anchor.startLine === b.anchor.startLine) continue;
        if (snapshots(a.anchor.path, b.anchor.path)) continue;
        if (!comparable(a, b)) continue;
        if (!differs(a.quantity.value, b.quantity.value)) continue;
        // A table row names its subject; a sentence only hints at it, so two need more in common.
        const overlap = sameSubject(a.concepts, b.concepts, a.group || b.group ? 1 : 2);
        if (overlap < MIN_OVERLAP) continue;
        findings.push({
          id: `conflict:${a.id}|${b.id}`,
          kind: "value-vs-docs",
          status: "contradicted",
          claim: {
            text: a.text,
            anchor: a.anchor,
            ...(a.entityId ? { entityId: a.entityId } : {}),
          },
          evidence: [{ kind: "doc", label: b.text, anchor: b.anchor }],
          message: `${where(a)} says "${a.quantity.raw}", but ${where(b)} says "${b.quantity.raw}".`,
          confidence: Math.min(1, 0.5 + overlap / 2),
        });
      }
    }
  }
  return findings;
}
