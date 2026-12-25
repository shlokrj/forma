/**
 * From docs to building (phase 9, milestone 4): what to build next and where the docs and the code
 * disagree, for the user's agent, from the same scan the Timeline and Checks views use. Pure.
 */
import type { Entity } from "../model/types.js";
import type { ScanResult } from "../scan.js";
import type { Finding } from "../verify/types.js";
import type { DocsCheck } from "./handoff.js";

/** A place in a doc or the code, as `path:line`. */
const at = (a: { path: string; startLine: number }) => `${a.path}:${a.startLine}`;

/** One place the docs and the code disagree, with both sides. */
export interface Drift {
  status: "contradicted" | "missing" | "stale";
  message: string;
  /** The doc's line. */
  doc: { text: string; at: string };
  /** What the code (or another doc) says, where. */
  found: { label: string; at: string }[];
}

const ALERT = new Set<Finding["status"]>(["contradicted", "missing", "stale"]);

/** Where the docs and the code disagree, surest first, as the Checks view lists them. */
export function docDrift(scan: ScanResult): Drift[] {
  return scan.verification.findings
    .filter((f) => ALERT.has(f.status))
    .sort((a, b) => b.confidence - a.confidence)
    .map((f) => ({
      status: f.status as Drift["status"],
      message: f.message,
      doc: { text: f.claim.text, at: at(f.claim.anchor) },
      found: f.evidence.map((e) => ({ label: e.label, at: at(e.anchor) })),
    }));
}

/** A piece of work left, where the docs say it, and the feature it is for. */
export interface Work {
  name: string;
  at: string;
  for?: string;
}

export interface NextStep {
  /**
   * What comes first: the docs the idea asked for, then what disagrees with the code, then the
   * roadmap's next milestone, then the requirements left open. `done` when nothing is left.
   */
  stage: "docs" | "fix" | "build" | "requirements" | "done";
  /** One plain sentence. */
  summary: string;
  /** For `docs`: the files not written as asked. */
  docs?: string[];
  /** For `fix`: the disagreements, surest first. */
  fix?: Drift[];
  /** For `build`: the milestone and its work left, in the roadmap's order. */
  milestone?: { name: string; at: string };
  work?: Work[];
}

const SHOWN = 5;
const src = (e: Entity) => (e.sources[0] ? at(e.sources[0].anchor) : "");

/**
 * What to do next in this folder. Only from what the docs and the code say, in a fixed order:
 * an agent that follows it finishes the docs, keeps them true, then builds in the roadmap's order.
 */
export function nextStep(scan: ScanResult, docs?: DocsCheck): NextStep {
  const unwritten = docs?.files.filter((f) => f.state === "missing" || f.state === "off") ?? [];
  if (unwritten.length)
    return {
      stage: "docs",
      summary: `Finish the docs first: ${unwritten.length} of ${docs!.total} ${docs!.total === 1 ? "isn't" : "aren't"} written as asked. Call check_docs for what is off in each.`,
      docs: unwritten.map((f) => f.path),
    };

  const drift = docDrift(scan);
  if (drift.length)
    return {
      stage: "fix",
      summary: `Fix where the docs and the code disagree first (${drift.length}): change whichever is wrong, and say which in the docs.`,
      fix: drift.slice(0, SHOWN),
    };

  const { entities, relations } = scan.model;
  const byId = new Map(entities.map((e) => [e.id, e]));
  const milestones = entities
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.type === "milestone")
    .sort(
      (a, b) =>
        (a.e.sources[0]?.anchor.path ?? "").localeCompare(b.e.sources[0]?.anchor.path ?? "") ||
        Number(a.e.attrs.order ?? a.i) - Number(b.e.attrs.order ?? b.i),
    )
    .map(({ e }) => e);
  const tasksOf = (m: Entity) =>
    relations
      .filter((r) => r.type === "scheduled_in" && r.target === m.id)
      .map((r) => byId.get(r.source))
      .filter((t): t is Entity => Boolean(t) && t!.status !== "done");
  const tracked = (t: Entity) =>
    relations
      .filter((r) => r.type === "tracks" && r.source === t.id)
      .map((r) => byId.get(r.target)?.name)
      .find(Boolean);
  for (const m of milestones) {
    const left = tasksOf(m);
    if (!left.length) continue;
    return {
      stage: "build",
      summary: `Build what is left in ${m.name} (${left.length}), in the roadmap's order, ticking each off in the roadmap as it is done.`,
      milestone: { name: m.name, at: src(m) },
      work: left.slice(0, SHOWN).map((t) => {
        const f = tracked(t);
        return { name: t.name, at: src(t), ...(f && { for: f }) };
      }),
    };
  }

  const open = entities.filter((e) => e.type === "requirement" && e.status !== "done");
  if (open.length) {
    const featureOf = (e: Entity) =>
      relations
        .filter((r) => r.type === "part_of" && r.source === e.id)
        .map((r) => byId.get(r.target))
        .find((f) => f?.type === "feature")?.name;
    return {
      stage: "requirements",
      summary: `The roadmap has nothing left, but ${open.length} ${open.length === 1 ? "requirement is" : "requirements are"} not checked off. Build them, or plan them in the roadmap.`,
      work: open.slice(0, SHOWN).map((r) => {
        const f = featureOf(r);
        return { name: r.name, at: src(r), ...(f && { for: f }) };
      }),
    };
  }
  return {
    stage: "done",
    summary:
      "Nothing is left: the docs are written, agree with the code, and the roadmap is done. Plan what comes next in the roadmap.",
  };
}

const list = (xs: Work[]) => xs.map((w) => `- ${w.name}${w.for ? ` (for ${w.for})` : ""}, ${w.at}`);

export function driftText(drift: Drift[]): string {
  if (!drift.length) return "Nothing Forma checked disagrees: the docs and the code agree.";
  return drift
    .map((d) =>
      [
        `- ${d.message}`,
        `  The doc, ${d.doc.at}: ${d.doc.text}`,
        ...d.found.map((f) => `  Found, ${f.at}: ${f.label}`),
      ].join("\n"),
    )
    .join("\n");
}

export function nextText(n: NextStep): string {
  return [
    n.summary,
    ...(n.docs ?? []).map((p) => `- ${p}`),
    ...(n.fix ? [driftText(n.fix)] : []),
    ...(n.milestone ? [`${n.milestone.name}, ${n.milestone.at}:`] : []),
    ...list(n.work ?? []),
  ].join("\n");
}
