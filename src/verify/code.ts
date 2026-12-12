/** Docs against code: stated values, file references and the work the docs say is done. */
import type { CodeFile, CodeIndex, ConfigValue } from "../code/types.js";
import { UNIT_SECONDS, type TimeUnit } from "../code/values.js";
import { featureFolder, isTemplate } from "../model/folders.js";
import type { Entity, ProjectModel } from "../model/types.js";
import type { SourceAnchor } from "../parse/types.js";
import type { ScannedDoc } from "../scan.js";
import { formatQuantity } from "./claims.js";
import { differs, sameSubject } from "./docs.js";
import { conceptWords, concepts, objectsIn } from "./text.js";

/** Subjects too common to identify a setting on their own. */
const GENERIC = new Set(
  concepts(
    "file item page text name field line row list entry record request data object resource content account",
  ),
);
import type { Claim, Evidence, Finding } from "./types.js";

const at = (a: SourceAnchor) => `${a.path}:${a.startLine}`;

/** Setting names that hold a time: `SESSION_TIMEOUT`, `pollInterval`, `cache_ttl`. */
const TIME_NAME =
  /time|ttl|interval|delay|duration|expir|period|age|window|wait|cooldown|backoff|retention|frequency|lifetime|deadline|lease|poll|sec|minute|hour|day|week|month|year/i;
const norm = (key: string) => key.toLowerCase().replace(/[.-]/g, "_");

const configEvidence = (c: ConfigValue): Evidence => ({
  kind: "config",
  label: `${c.name} = ${c.raw}`,
  anchor: c.anchor,
});

/** What a config value amounts to in the claim's dimension, for each unit it could be in. */
function readings(
  c: ConfigValue,
  dim: Claim["quantity"]["dim"],
): { value: number; unit?: string }[] {
  if (c.number === undefined) return [];
  if (dim === "time") {
    if (c.unit) return [{ value: c.number * UNIT_SECONDS[c.unit] }];
    // A number with no unit is a time only if its name says so: `test_size = 0.2` is not.
    if (!TIME_NAME.test(c.name)) return [];
    // No unit in the code or the name: any common unit could be meant.
    return (["s", "ms", "min", "h", "d"] as TimeUnit[]).map((u) => ({
      value: c.number! * UNIT_SECONDS[u],
      unit: u,
    }));
  }
  if (dim === "size") {
    const named = c.name
      .match(/(kilobytes|megabytes|gigabytes|bytes|kb|mb|gb)$/i)?.[1]
      ?.toLowerCase();
    const k = {
      bytes: 1,
      kb: 1024,
      kilobytes: 1024,
      mb: 1024 ** 2,
      megabytes: 1024 ** 2,
      gb: 1024 ** 3,
      gigabytes: 1024 ** 3,
    } as Record<string, number>;
    return named
      ? [{ value: c.number * k[named]! }]
      : [{ value: c.number }, { value: c.number * 1024 }, { value: c.number * 1024 ** 2 }];
  }
  return c.unit ? [] : [{ value: c.number }];
}

/** Config values that set what a claim talks about, best first. */
function candidatesFor(
  claim: Claim,
  config: ConfigValue[],
  conceptsOf: (c: ConfigValue) => string[],
) {
  const out: { c: ConfigValue; score: number }[] = [];
  for (const c of config) {
    if (c.number === undefined) continue;
    if (claim.key) {
      const [a, b] = [norm(claim.key), norm(c.name)];
      // MONICA_FREE_CONTACT_LIMIT is monica.free_contact_limit; a bare `limit` is not enough.
      const [short, long] = a.length <= b.length ? [a, b] : [b, a];
      if (a === b || (short.includes("_") && long.endsWith(`_${short}`))) out.push({ c, score: 1 });
      continue;
    }
    const cs = conceptsOf(c);
    // "4 columns" is only about a setting that names columns.
    if (claim.quantity.noun && !concepts(claim.quantity.noun).some((n) => cs.includes(n))) continue;
    const score = sameSubject(claim.concepts, cs);
    if (score < 0.67) continue;
    // Words like "file" or "page" alone do not say which file or page.
    if (!objectsIn(claim.concepts).some((o) => cs.includes(o) && !GENERIC.has(o))) continue;
    out.push({ c, score });
  }
  return out.sort((x, y) => y.score - x.score);
}

/** Stated amounts against the config values the code sets. */
export function checkValues(claims: Claim[], code: CodeIndex): Finding[] {
  const memo = new Map<ConfigValue, string[]>();
  const conceptsOf = (c: ConfigValue) => {
    let cs = memo.get(c);
    if (!cs) memo.set(c, (cs = concepts(c.name)));
    return cs;
  };
  const findings: Finding[] = [];
  for (const claim of claims) {
    const candidates = candidatesFor(claim, code.config, conceptsOf).filter(
      ({ c }) => readings(c, claim.quantity.dim).length > 0,
    );
    if (!candidates.length) continue;
    const agree = candidates.find(({ c }) =>
      readings(c, claim.quantity.dim).some((r) => !differs(r.value, claim.quantity.value)),
    );
    const base = {
      kind: "value-vs-code" as const,
      claim: {
        text: claim.text,
        anchor: claim.anchor,
        ...(claim.entityId ? { entityId: claim.entityId } : {}),
      },
    };
    if (agree) {
      const r = readings(agree.c, claim.quantity.dim).find(
        (x) => !differs(x.value, claim.quantity.value),
      )!;
      findings.push({
        ...base,
        id: `value:${claim.id}`,
        status: "verified",
        evidence: [configEvidence(agree.c)],
        message: `${at(agree.c.anchor)} sets ${agree.c.name} = ${agree.c.raw}${r.unit ? ` (${formatQuantity({ value: r.value, dim: claim.quantity.dim })} if in ${r.unit === "min" ? "minutes" : r.unit})` : ""}, as ${at(claim.anchor)} says.`,
        confidence: Math.min(agree.score, r.unit ? 0.6 : 1),
      });
      continue;
    }
    const best = candidates[0]!;
    const rs = readings(best.c, claim.quantity.dim);
    const shown =
      rs.length === 1 && claim.quantity.dim !== "count"
        ? ` (${formatQuantity({ value: rs[0]!.value, dim: claim.quantity.dim })})`
        : "";
    findings.push({
      ...base,
      id: `value:${claim.id}`,
      status: "contradicted",
      evidence: candidates.slice(0, 3).map(({ c }) => configEvidence(c)),
      message: `${at(claim.anchor)} says "${claim.quantity.raw}", but ${at(best.c.anchor)} sets ${best.c.name} = ${best.c.raw}${shown}.`,
      // Without a unit the code's number could still mean the same amount in some odd unit.
      confidence: best.score * (rs.length > 1 ? 0.7 : 1),
    });
  }
  return findings;
}

/** Docs that describe the past or a template, not the code as it is. */
const HISTORY = new Set(["changelog", "progress"]);

const PATH =
  /(?:^|[\s(`"'[])((?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+\.[a-z][a-z0-9]{0,5})(?=$|[\s)`"',:;\]]|\.(?:\s|$))/gi;

const REMOVES =
  /\b(delete|deletes|deleted|remove|removes|removed|drop|rename|renamed|move|moved|retire|replace|replaced|merge|merged)\b/i;

const RUNTIME = /\.(log|sqlite|sqlite3|db|key|pem|crt|pid|lock|cache|tmp)$/i;

/** Placeholders, globs and templated names are not real paths. */
const PLACEHOLDER =
  /YYYY|XXX|NNN|[{}<>*]|\.\.\.|\/(CASE|NAME|ID|SLUG|FILE|KEY|FOO|BAR|EXAMPLE|YOUR[A-Z_]*)\.[a-z0-9]+$/;

/** File paths a line of text mentions: `app/Models/Group.php`, `src/auth/session.ts`. */
export function pathsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PATH)) {
    const p = m[1]!.replace(/^\.\//, "");
    if (/^[a-z]+:\/\//i.test(p) || /\.(com|org|io|net|dev)\//i.test(p) || p.startsWith("../"))
      continue;
    if (PLACEHOLDER.test(p) || PLACEHOLDER.test(m[0]!)) continue;
    out.push(p);
  }
  return [...new Set(out)];
}

/** What is true of the repo beyond the files Forma read. */
export interface RepoFacts {
  /** Files that exist but were not read (test fixtures): naming one is not naming a lost file. */
  present?: readonly string[];
  /** Whether git is told to ignore a path: such files are kept out of the repo on purpose. */
  gitignored?: (path: string) => boolean;
}

/**
 * Where a path is the destination of a copy or move ("Copy a.json to shared/b.json"): it is
 * meant to appear, so it need not exist yet.
 */
function isDestination(text: string, ref: string): boolean {
  const at = text.indexOf(ref);
  if (at < 0) return false;
  return /\b(copy|copies|copied|move|moves|rename|renames|promote|promotes|save|saves|write|writes|export|exports|place|put)\b(?:[^.;]|\.(?!\s))*\b(to|into|at|as)\s*[`"']?$/i.test(
    text.slice(0, at),
  );
}

/** Paths that docs mention: do they exist? A ticked task about a missing file is stale. */
export function checkPaths(
  docs: ScannedDoc[],
  code: CodeIndex,
  locate: (path: string, line: number) => string | undefined,
  { present = [], gitignored = () => false }: RepoFacts = {},
): Finding[] {
  const all = present.length ? [...code.paths, ...present] : code.paths;
  const exists = new Set(all);
  const dirs = new Set<string>();
  for (const p of all) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  const top = new Set(all.filter((p) => p.includes("/")).map((p) => p.split("/")[0]!));
  // "Models/Group.php" in a doc may be short for app/Models/Group.php.
  const bySuffix = (ref: string) => all.some((p) => p.endsWith(`/${ref}`));
  // Logs, databases and keys appear when the app runs, often in folders git is told to ignore.
  const generated = (ref: string) =>
    RUNTIME.test(ref) || exists.has(`${ref.slice(0, ref.lastIndexOf("/"))}/.gitignore`);
  // "GET docs/api/v1/openapi.json" names a route, not a file.
  const routes = new Set(code.routes.map((r) => r.path));
  const isRoute = (ref: string) => routes.has(`/${ref}`);
  const byDir = new Map<string, string[]>();
  for (const p of code.paths) {
    const dir = p.slice(0, Math.max(0, p.lastIndexOf("/")));
    const list = byDir.get(dir) ?? [];
    list.push(p);
    byDir.set(dir, list);
  }

  const findings: Finding[] = [];
  for (const doc of docs) {
    if (HISTORY.has(doc.classification.kind) || isTemplate(doc.path)) continue;
    const docDir = doc.path.includes("/") ? doc.path.slice(0, doc.path.lastIndexOf("/")) : "";
    const living = !/(^|\/)\./.test(doc.path) && !featureFolder(doc.path);
    for (const item of [...doc.listItems, ...doc.paragraphs]) {
      const refs = pathsIn(item.text);
      if (!refs.length) continue;
      const found: string[] = [];
      const missing: string[] = [];
      const checked = "checked" in item ? item.checked : null;
      // A task not done yet is a plan: its files need not exist.
      if (checked === false) continue;
      // Done deleting, renaming or moving a file: it is expected to be gone.
      const removes = checked === true && REMOVES.test(item.text);
      for (const ref of refs) {
        const local = docDir ? `${docDir}/${ref}` : ref;
        if (exists.has(ref) || exists.has(local) || dirs.has(ref))
          found.push(exists.has(ref) ? ref : local);
        else if (bySuffix(ref)) found.push(all.find((p) => p.endsWith(`/${ref}`))!);
        else if (isRoute(ref)) continue;
        else if (
          top.has(ref.split("/")[0]!) &&
          !removes &&
          !generated(ref) &&
          !gitignored(ref) &&
          !isDestination(item.text, ref)
        )
          missing.push(ref);
        // Otherwise the path is about some other repo or an example: not ours to check.
      }
      if (!found.length && !missing.length) continue;
      if (!missing.length && checked !== true) continue;
      // Prose about files only goes stale in living docs. Agent tooling names files it creates
      // as it runs, and a feature folder's research and plans describe the code as it was then.
      if (checked === null && !living) continue;
      const entityId = locate(doc.path, item.anchor.startLine);
      const fileEvidence = (p: string, label = p): Evidence => ({
        kind: "file",
        label,
        anchor: { path: p, startLine: 1, endLine: 1 },
      });
      // A file with nearly the same name where the missing one should be was probably renamed.
      const similar = missing
        .map(
          (ref) =>
            [ref, nearest(ref, byDir.get(ref.slice(0, ref.lastIndexOf("/"))) ?? [])] as const,
        )
        .filter((x): x is readonly [string, string] => x[1] !== null);
      const evidence: Evidence[] = [
        ...similar.map(([, p]) => fileEvidence(p, `${p} (similar name)`)),
        ...found.slice(0, 3).map((p) => fileEvidence(p)),
      ];
      const renamed = similar.length
        ? ` ${similar.length === 1 ? "A similar file is" : "Similar files are"} there: ${similar.map(([, p]) => p.split("/").pop()).join(", ")}.`
        : "";
      // Ticked as done but the file is not there: missing. Described in prose: the doc is stale.
      const status = !missing.length ? "verified" : checked === true ? "missing" : "stale";
      const list = (ps: string[]) =>
        ps.slice(0, 3).join(", ") + (ps.length > 3 ? ` and ${ps.length - 3} more` : "");
      findings.push({
        id: `path:${doc.path}:${item.anchor.startLine}`,
        kind: "path",
        status,
        claim: { text: item.text, anchor: item.anchor, ...(entityId ? { entityId } : {}) },
        evidence,
        message:
          status === "missing"
            ? `${at(item.anchor)} is ticked as done, but ${list(missing)} ${missing.length === 1 ? "does" : "do"} not exist.${renamed}`
            : missing.length
              ? `${at(item.anchor)} mentions ${list(missing)}, which ${missing.length === 1 ? "does" : "do"} not exist.${renamed}`
              : `${list(found)} ${found.length === 1 ? "exists" : "exist"}, as ${at(item.anchor)} says.`,
        confidence: status === "stale" ? 0.6 : 0.9,
      });
    }
  }
  return findings;
}

/** Edit distance between two short strings. */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** The file in `siblings` whose name is closest to the missing `ref`'s, if it is close. */
export function nearest(ref: string, siblings: string[]): string | null {
  const name = ref.split("/").pop()!.toLowerCase();
  const ext = name.slice(name.lastIndexOf("."));
  let best: { p: string; d: number } | null = null;
  for (const p of siblings) {
    const other = p.split("/").pop()!.toLowerCase();
    if (!other.endsWith(ext)) continue;
    const d = editDistance(name, other);
    if (!best || d < best.d) best = { p, d };
  }
  if (!best) return null;
  // A letter or two apart (DeliverNotification.php → DeliverNotifications.php), or renumbered
  // (02-health.php → 10-health.php). Anything further is more likely a different file.
  const unnumbered = (n: string) => n.replace(/^\d+[-_.]/, "");
  const other = best.p.split("/").pop()!.toLowerCase();
  const renumbered = /^\d+[-_.]/.test(name) && unnumbered(name) === unnumbered(other);
  return renumbered || (best.d <= 2 && best.d <= name.length * 0.15) ? best.p : null;
}

/** Thresholds on the share of a statement's weighted concepts that one file has. */
const STRONG = 0.75;
const SOME = 0.4;

/**
 * Requirements and tasks against the code, by the words they share with one file. Words are
 * weighted by rarity, so "contact" in a contacts app counts for little and "argon2" for a lot.
 */
export function checkWork(
  model: ProjectModel,
  code: CodeIndex,
  skipLines: Set<string>,
  /** Filled with requirements and tasks (done, or with no checkbox) that matched no code. */
  unmatched?: string[],
): Finding[] {
  // Agent tooling (.specify/, .claude/, .github/) is not the product the docs describe.
  const files = code.files.filter((f) => !f.test && f.lang !== "env" && !/(^|\/)\./.test(f.path));
  if (!files.length) return [];
  const fileConcepts = files.map((f) => new Set(concepts(f.words.join(" "))));
  const postings = new Map<string, number[]>();
  fileConcepts.forEach((cs, i) => {
    for (const c of cs) {
      const list = postings.get(c) ?? [];
      list.push(i);
      postings.set(c, list);
    }
  });
  const n = files.length;
  const weight = (c: string) => {
    const df = postings.get(c)?.length ?? 0;
    return df ? Math.log(1 + n / df) : 0;
  };
  const rarest = Math.log(1 + n);
  const symbolsByFile = new Map<string, string[][]>();
  for (const sym of code.symbols) {
    const list = symbolsByFile.get(sym.anchor.path) ?? [];
    list.push(concepts(sym.name));
    symbolsByFile.set(sym.anchor.path, list);
  }

  const findings: Finding[] = [];
  for (const e of model.entities) {
    if (e.type !== "requirement" && e.type !== "task") continue;
    const src = e.sources[0];
    if (!src || skipLines.has(`${src.anchor.path}:${src.anchor.startLine}`)) continue;
    // Lines that name files are about those files; activities are not code.
    if (pathsIn(e.name).length || ACTIVITY.test(cleanStatement(e.name))) continue;
    const spoken = conceptWords(cleanStatement(e.name));
    const definesCount = (i: number) =>
      (symbolsByFile.get(files[i]!.path) ?? []).filter((sc) => sc.some((c) => spoken.has(c)))
        .length;
    const cs = [...spoken.keys()];
    if (cs.length < 2) continue;

    // Score each file that has any of the words.
    const scores = new Map<number, number>();
    for (const c of cs)
      for (const i of postings.get(c) ?? []) scores.set(i, (scores.get(i) ?? 0) + weight(c));
    // Words found nowhere in the code count half: they may be the docs' words for the same thing.
    const known = cs.reduce((t, c) => t + weight(c), 0);
    const absent = cs.filter((c) => !postings.has(c)).length;
    const lenient = known + absent * rarest * 0.5;
    // The best file; on a tie, the one that defines the most matching symbols.
    let best = -1;
    let bestScore = 0;
    let bestDefines = 0;
    for (const [i, s] of scores) {
      if (s < bestScore - 1e-9) continue;
      const defines = s > bestScore + 1e-9 || best < 0 ? -1 : definesCount(i);
      if (s > bestScore + 1e-9 || defines > bestDefines) {
        [best, bestScore, bestDefines] = [i, s, definesCount(i)];
      }
    }
    const matched = best >= 0 ? cs.filter((c) => fileConcepts[best]!.has(c)) : [];
    const share = lenient ? bestScore / lenient : 0;
    const status = statusFor(e, share, matched.length);
    if (!status) {
      if (e.status === "done" || e.status === "unknown") unmatched?.push(e.id);
      continue;
    }

    const file = best >= 0 ? files[best]! : undefined;
    const evidence = file ? evidenceIn(file, matched, code) : [];
    findings.push({
      id: `work:${e.id}`,
      kind: "work-vs-code",
      status,
      claim: { text: e.name, anchor: src.anchor, entityId: e.id },
      evidence,
      message: workMessage(
        e,
        status,
        file,
        matched.map((c) => spoken.get(c) ?? c),
        cs.filter((c) => !matched.includes(c)).map((c) => spoken.get(c) ?? c),
      ),
      confidence: Math.round(Math.min(1, share) * 100) / 100,
    });
  }
  return findings;
}

/**
 * Matching by words finds code that looks like a statement's, which is evidence, not proof. So it
 * reports what it found (verified, partial) and never raises an alert on its own.
 */
function statusFor(e: Entity, share: number, matched: number): Finding["status"] | null {
  if (e.status !== "done" && e.status !== "unknown") return null;
  if (share >= STRONG && matched >= 2) return "verified";
  return share >= SOME && matched >= 1 ? "partial" : null;
}

/** Tasks that are things to do rather than code to write. */
const ACTIVITY =
  /^\s*(run|rerun|verify|confirm|check|walk|test|review|screenshot|open|name|keep|document|measure|record|ask|read|search|grep|audit|try|time|compare|list|note|commit|push|merge|release|deploy|announce)\b/i;

/** Ids, story tags and paths are not what a statement is about. */
const cleanStatement = (text: string) =>
  text
    .replace(/\b(T|FR|NFR|SC|US|REQ)-?\d+\b|\[[^\]]*\]/g, " ")
    .replace(PATH, " ")
    .replace(/`[^`]*`/g, " ");

function evidenceIn(file: CodeFile, matched: string[], code: CodeIndex): Evidence[] {
  const want = new Set(matched);
  const symbols = code.symbols
    .filter((s) => s.anchor.path === file.path && concepts(s.name).some((c) => want.has(c)))
    .slice(0, 3);
  if (symbols.length)
    return symbols.map((s) => ({ kind: "symbol", label: s.name, anchor: s.anchor }));
  return [
    { kind: "file", label: file.path, anchor: { path: file.path, startLine: 1, endLine: 1 } },
  ];
}

function workMessage(
  e: Entity,
  status: Finding["status"],
  file: CodeFile | undefined,
  matched: string[],
  unmatched: string[],
): string {
  const what = e.type === "task" ? "task" : "requirement";
  return status === "verified"
    ? `Code for this ${what} seems to be in ${file!.path}.`
    : `${file!.path} covers part of this ${what} (${matched.join(", ")}), not ${unmatched.join(", ")}.`;
}
