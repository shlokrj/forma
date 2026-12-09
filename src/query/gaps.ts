/**
 * Gap analysis: which requirements (or tasks) are not built. Combines what the docs say (ticked or
 * not) with what verification found in the code.
 */
import type { Entity } from "../model/types.js";
import type { SourceAnchor } from "../parse/types.js";
import {
  dedupeAnchors,
  displayName,
  entityItem,
  group,
  listNames,
  plural,
  type QueryContext,
} from "./context.js";
import type { Answer, AnswerGroup, AnswerItem } from "./types.js";

type Kind = "disagrees" | "no-code" | "partial" | "open";

const GROUPS: [Kind, string][] = [
  ["disagrees", "The code disagrees"],
  ["no-code", "No code matches"],
  ["partial", "Partly in the code"],
  ["open", "Not done yet"],
];

const OPEN = new Set(["open", "planned", "in-progress"]);

/** Requirements or tasks that the docs or the code show as not built, grouped by why. */
export function gaps(
  cx: QueryContext,
  options: { scope?: string; type?: "requirement" | "task" } = {},
): Answer {
  const scope = options.scope ? cx.byId.get(options.scope) : undefined;
  const pool = options.scope ? inScope(cx, options.scope) : cx.model.entities;
  // Milestones plan tasks; features are made of requirements, or of tasks when they have none.
  const type =
    options.type ??
    (scope?.type !== "milestone" && pool.some((e) => e.type === "requirement")
      ? "requirement"
      : "task");
  const items = pool.filter((e) => e.type === type);
  const unmatched = new Set(cx.verification.unmatched);

  const sorted = new Map<Kind, AnswerItem[]>(GROUPS.map(([k]) => [k, []]));
  const cover = new Map<string, number>();
  let built = 0;
  let unchecked = 0;
  for (const e of items) {
    const top = cx.findings.get(e.id)?.[0];
    const owner = ownerOf(cx, e);
    // "in Authentication" for a requirement; a task says what it tracks.
    const where = !owner ? "" : e.type === "task" ? `` : ` in ${displayName(owner)}`;
    const tracks = owner && e.type === "task" ? ` Tracks ${displayName(owner)}.` : "";
    const evidence: SourceAnchor[] = top
      ? top.evidence.map((ev) => ev.anchor).filter((a) => a.path !== e.sources[0]?.anchor.path)
      : [];
    let kind: Kind | null = null;
    let why = "";
    if (top && (top.status === "contradicted" || top.status === "missing")) {
      kind = "disagrees";
      why = top.message;
    } else if (unmatched.has(e.id)) {
      kind = "no-code";
      why =
        e.status === "done"
          ? `Ticked off${where}, but no source file shares its words.${tracks}`
          : `No source file shares its words.${tracks}`;
    } else if (top?.status === "partial" && top.kind === "work-vs-code") {
      kind = "partial";
      why = top.message;
    } else if (OPEN.has(e.status)) {
      kind = "open";
      why = `Not ticked off${where}.${tracks}`;
    } else if (top?.status === "verified") {
      built++;
    } else {
      unchecked++;
    }
    if (kind) {
      sorted.get(kind)!.push(entityItem(cx, e, why, 0, dedupeAnchors(evidence)));
      if (kind === "partial") cover.set(e.id, top!.confidence);
    }
  }
  // The least covered first.
  sorted.get("partial")!.sort((a, b) => (cover.get(refId(a)) ?? 0) - (cover.get(refId(b)) ?? 0));

  const groups: AnswerGroup[] = GROUPS.flatMap(([kind, title]) => {
    const list = sorted.get(kind)!;
    return list.length ? [group(kind, title, list)] : [];
  });
  const gapIds = groups.flatMap((g) => sorted.get(g.id as Kind)!.map((i) => i.ref));
  return {
    query: {
      kind: "gaps",
      ...(options.scope ? { scope: options.scope } : {}),
      ...(options.type ? { type: options.type } : {}),
    },
    summary: summarize(
      type,
      scope ? displayName(scope) : null,
      items.length,
      sorted,
      built,
      unchecked,
    ),
    focus: scope ? [{ kind: "entity", id: scope.id }] : [],
    groups,
    highlight: {
      entities: gapIds.flatMap((r) => (r.kind === "entity" ? [r.id] : [])),
      relations: [],
    },
  };
}

const refId = (i: AnswerItem) => (i.ref.kind === "entity" ? i.ref.id : "");

/** Everything that belongs to a feature, requirement or milestone: its parts and tracked work. */
export function inScope(cx: QueryContext, scopeId: string): Entity[] {
  const seen = new Set<string>([scopeId]);
  const queue = [scopeId];
  while (queue.length) {
    const id = queue.shift()!;
    for (const r of cx.in.get(id) ?? []) {
      if (r.type !== "part_of" && r.type !== "tracks" && r.type !== "scheduled_in") continue;
      if (seen.has(r.source)) continue;
      seen.add(r.source);
      queue.push(r.source);
    }
    // A milestone's tasks bring the requirements they track.
    if (cx.byId.get(id)?.type === "task" && cx.byId.get(scopeId)?.type === "milestone") {
      for (const r of cx.out.get(id) ?? []) {
        if (r.type === "tracks" && !seen.has(r.target)) {
          seen.add(r.target);
          if (cx.byId.get(r.target)?.type === "requirement") queue.push(r.target);
        }
      }
    }
  }
  seen.delete(scopeId);
  return [...seen].flatMap((id) => {
    const e = cx.byId.get(id);
    return e ? [e] : [];
  });
}

/** The feature (or requirement) a requirement or task belongs to. */
function ownerOf(cx: QueryContext, e: Entity): Entity | null {
  for (const r of cx.out.get(e.id) ?? []) {
    if (r.type === "part_of" || r.type === "tracks") return cx.byId.get(r.target) ?? null;
  }
  return null;
}

function summarize(
  type: "requirement" | "task",
  scope: string | null,
  total: number,
  sorted: Map<Kind, AnswerItem[]>,
  built: number,
  unchecked: number,
): string {
  const noun = type === "requirement" ? "requirement" : "task";
  const where = scope ? ` in ${scope}` : "";
  if (!total) return `There are no ${noun}s${where} in the docs.`;
  const n = (k: Kind) => sorted.get(k)!.length;
  const parts = [
    n("open") ? `${n("open")} ${n("open") === 1 ? "is" : "are"} not done yet` : "",
    n("disagrees")
      ? `${n("disagrees")} ${n("disagrees") === 1 ? "is" : "are"} contradicted by the code`
      : "",
    n("no-code") ? `${n("no-code")} match${n("no-code") === 1 ? "es" : ""} no code` : "",
    n("partial") ? `${n("partial")} ${n("partial") === 1 ? "is" : "are"} partly in the code` : "",
  ].filter(Boolean);
  const head = parts.length
    ? `Of ${plural(total, noun)}${where}, ${listNames(parts, 4)}.`
    : `All ${plural(total, noun)}${where} are done, and none is contradicted by the code.`;
  const tail = [
    built ? `${built} seem${built === 1 ? "s" : ""} built.` : "",
    unchecked
      ? `${plural(unchecked, noun)} could not be checked against the code by ${unchecked === 1 ? "its" : "their"} words.`
      : "",
  ].filter(Boolean);
  return [head, ...tail].join(" ");
}
