/**
 * Impact analysis: what is affected if something changes. Walks the model's relations from the
 * changed entity (or the entities a doc defines, or the entities a source file builds), then
 * collects the docs that describe what was reached and the code that builds it.
 */
import type { Entity, EntityType, Relation, RelationType } from "../model/types.js";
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
import type { Answer, AnswerGroup, AnswerItem, Target } from "./types.js";

/**
 * How a change carries on from an item it reached:
 * - "down": to what is part of the item, uses it, or tracks it (the item itself changed).
 * - "users": only to what uses the item or tracks it. Something that uses a changed component is
 *   affected, but its requirements are not, unless the item itself changes.
 * - "up": to what the item is part of, without spreading back down to its siblings.
 */
type Mode = "down" | "users" | "up";

interface Rule {
  type: RelationType;
  /** "in": the relation points at the changed item; "out": it starts there. */
  dir: "in" | "out";
  /** How the reached item relates to the item it was reached from, as a verb phrase. */
  verb: string;
  /** Mode to carry on in, or null to stop at the reached item. */
  next: Mode | null;
}

const USERS: Rule[] = [
  { type: "depends_on", dir: "in", verb: "uses", next: "users" },
  { type: "designed_in", dir: "in", verb: "is designed with", next: "users" },
  { type: "decided_by", dir: "in", verb: "follows", next: "users" },
  { type: "tracks", dir: "in", verb: "tracks", next: "users" },
  { type: "scheduled_in", dir: "out", verb: "plans", next: null },
];

const DOWN: Rule[] = [
  ...USERS,
  { type: "part_of", dir: "in", verb: "is part of", next: "down" },
  { type: "scheduled_in", dir: "in", verb: "is planned in", next: null },
];

const UP: Rule[] = [
  { type: "part_of", dir: "out", verb: "includes", next: "up" },
  { type: "tracks", dir: "out", verb: "is tracked by", next: "up" },
  ...USERS.filter((r) => r.type !== "tracks" && r.dir === "in"),
];

const RULES: Record<Mode, Rule[]> = { down: DOWN, users: USERS, up: UP };

/** Only what the changed item itself is mentioned in: mentions are history, not structure. */
const WEAK: Rule[] = [
  { type: "mentions", dir: "in", verb: "mentions", next: null },
  { type: "references", dir: "in", verb: "links to", next: null },
];

const MAX_DEPTH = 4;

interface Reached {
  entity: Entity;
  depth: number;
  /** The item it was reached from, and how; null for what changed. */
  from: { id: string; verb: string; relation: Relation } | null;
}

/** What changes when the target changes. */
export function impact(cx: QueryContext, target: Target): Answer {
  const seeds = seedsOf(cx, target);
  const reached = walk(cx, seeds);
  const affected = [...reached.values()].filter((r) => r.depth > 0);
  const name = targetName(cx, target);

  const groups: AnswerGroup[] = [];
  if (target.kind !== "entity" && seeds.length) {
    groups.push(
      group(
        "changed",
        target.kind === "doc" ? "Defined in this doc" : "Built in this file",
        seeds.map((s) => entityItem(cx, s.entity, s.why, 0, s.cite)),
      ),
    );
  }
  for (const [type, title] of TYPE_GROUPS) {
    const items = affected
      .filter((r) => r.entity.type === type)
      .sort((a, b) => a.depth - b.depth || a.entity.name.localeCompare(b.entity.name))
      .map((r) => entityItem(cx, r.entity, chain(cx, reached, r), r.depth, citeRelation(r)));
    if (items.length) groups.push(group(type, title, items));
  }

  const docs = docsToReview(cx, target, [...reached.values()]);
  if (docs.length) groups.push(group("docs", "Docs to review", docs));
  const code = codeToReview(cx, target, [...reached.values()]);
  if (code.length) groups.push(group("code", "Code to review", code));

  return {
    query: { kind: "impact", target },
    summary: summarize(name, target, seeds.length, affected, docs.length, code.length),
    focus: [target],
    groups,
    highlight: {
      entities: [...reached.keys()],
      relations: [...reached.values()].flatMap((r) => (r.from ? [r.from.relation.id] : [])),
    },
  };
}

const TYPE_GROUPS: [EntityType, string][] = [
  ["feature", "Features"],
  ["requirement", "Requirements"],
  ["component", "Components"],
  ["ui-component", "Design components"],
  ["task", "Tasks"],
  ["milestone", "Milestones"],
  ["decision", "Decisions"],
  ["event", "Progress entries"],
];

interface Seed {
  id: string;
  entity: Entity;
  why: string;
  cite: SourceAnchor[];
  /**
   * A doc line that states a value the file sets: that line needs a look, but the entity it sits
   * under has not changed as a whole, so the change does not spread from it.
   */
  leaf?: boolean;
}

/** The entities a change to the target changes directly. */
function seedsOf(cx: QueryContext, target: Target): Seed[] {
  if (target.kind === "entity") {
    const e = cx.byId.get(target.id);
    return e ? [{ id: e.id, entity: e, why: "What changes.", cite: [] }] : [];
  }
  if (target.kind === "doc") {
    return cx.model.entities
      .filter((e) => e.sources[0]?.anchor.path === target.path)
      .map((e) => ({ id: e.id, entity: e, why: "Defined in this doc.", cite: [] }));
  }
  const seeds = new Map<string, Seed>();
  for (const [id, findings] of cx.findings) {
    const e = cx.byId.get(id);
    if (!e) continue;
    for (const f of findings) {
      if (f.status === "missing" || f.status === "stale") continue;
      const here = f.evidence.filter((ev) => ev.kind !== "doc" && ev.anchor.path === target.path);
      if (!here.length) continue;
      const seed = seeds.get(id) ?? {
        id,
        entity: e,
        why:
          f.kind === "value-vs-code"
            ? `States a value this file sets (${here[0]!.label}).`
            : `Seems to be built here (${here.map((h) => h.label).join(", ")}).`,
        cite: [],
        leaf: true,
      };
      if (f.kind !== "value-vs-code") seed.leaf = false;
      seed.cite.push(...here.map((h) => h.anchor));
      seeds.set(id, seed);
    }
  }
  return [...seeds.values()];
}

function walk(cx: QueryContext, seeds: Seed[]): Map<string, Reached> {
  const reached = new Map<string, Reached>();
  const queue: { id: string; mode: Mode | "seed" }[] = [];
  for (const s of seeds) {
    if (reached.has(s.id)) continue;
    reached.set(s.id, { entity: s.entity, depth: 0, from: null });
    if (!s.leaf) queue.push({ id: s.id, mode: "seed" });
  }
  while (queue.length) {
    const { id, mode } = queue.shift()!;
    const depth = reached.get(id)!.depth;
    if (depth >= MAX_DEPTH) continue;
    const rules = mode === "seed" ? [...DOWN, ...UP, ...WEAK] : RULES[mode];
    for (const rule of rules) {
      const rels = (rule.dir === "in" ? cx.in : cx.out).get(id) ?? [];
      for (const relation of rels) {
        if (relation.type !== rule.type) continue;
        const other = rule.dir === "in" ? relation.source : relation.target;
        const entity = cx.byId.get(other);
        if (!entity || reached.has(other)) continue;
        reached.set(other, { entity, depth: depth + 1, from: { id, verb: rule.verb, relation } });
        if (rule.next) queue.push({ id: other, mode: rule.next });
      }
    }
  }
  return reached;
}

/** "Uses API server, which uses Database." */
function chain(cx: QueryContext, reached: Map<string, Reached>, r: Reached): string {
  const parts: string[] = [];
  let at: Reached | undefined = r;
  while (at?.from && parts.length < 4) {
    const parent = cx.byId.get(at.from.id);
    parts.push(`${at.from.verb} ${parent ? displayName(parent) : at.from.id}`);
    at = reached.get(at.from.id);
  }
  const text = parts.join(", which ");
  return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
}

/** The line that states the relation, when it is not the entity's own definition. */
function citeRelation(r: Reached): SourceAnchor[] {
  const a = r.from?.relation.sources[0]?.anchor;
  return a ? [a] : [];
}

/** Docs that describe anything reached, citing the lines; and docs that link to a changed doc. */
function docsToReview(cx: QueryContext, target: Target, reached: Reached[]): AnswerItem[] {
  const byDoc = new Map<string, { names: string[]; anchors: SourceAnchor[] }>();
  for (const r of reached) {
    for (const s of r.entity.sources) {
      const path = s.anchor.path;
      if (target.kind === "doc" && path === target.path) continue;
      const d = byDoc.get(path) ?? { names: [], anchors: [] };
      const n = displayName(r.entity);
      if (!d.names.includes(n)) d.names.push(n);
      d.anchors.push(s.anchor);
      byDoc.set(path, d);
    }
  }
  const items: AnswerItem[] = [...byDoc.entries()].map(([path, d]) => ({
    ref: { kind: "doc", path },
    label: path,
    why: `Describes ${listNames(d.names)}.`,
    depth: 1,
    cite: dedupeAnchors(d.anchors).slice(0, 8),
  }));
  if (target.kind === "doc") {
    for (const e of cx.graph.edges) {
      // Doc nodes are named by their path.
      const from = e.source;
      if (e.target !== target.path || from === target.path || !cx.docTitles.has(from)) continue;
      const existing = items.find((i) => i.ref.kind === "doc" && i.ref.path === from);
      const anchors = e.links.map((l) => l.anchor);
      if (existing) {
        existing.why = `Links to it, and ${existing.why[0]!.toLowerCase()}${existing.why.slice(1)}`;
        existing.cite = dedupeAnchors([...anchors, ...existing.cite]).slice(0, 8);
      } else {
        items.push({
          ref: { kind: "doc", path: from },
          label: from,
          why: "Links to it.",
          depth: 1,
          cite: anchors.slice(0, 8),
        });
      }
    }
  }
  return items.sort((a, b) => b.cite.length - a.cite.length || a.label.localeCompare(b.label));
}

/** Source files that the checks tie to anything reached. */
function codeToReview(cx: QueryContext, target: Target, reached: Reached[]): AnswerItem[] {
  const byFile = new Map<string, { names: string[]; anchors: SourceAnchor[] }>();
  for (const r of reached) {
    for (const f of cx.findings.get(r.entity.id) ?? []) {
      if (f.status === "missing" || f.status === "stale") continue;
      for (const ev of f.evidence) {
        if (ev.kind === "doc") continue;
        const path = ev.anchor.path;
        if (target.kind === "code" && path === target.path) continue;
        const d = byFile.get(path) ?? { names: [], anchors: [] };
        const n = displayName(r.entity);
        if (!d.names.includes(n)) d.names.push(n);
        d.anchors.push(ev.anchor);
        byFile.set(path, d);
      }
    }
  }
  return [...byFile.entries()]
    .map(([path, d]): AnswerItem => ({
      ref: { kind: "code", path },
      label: path,
      why: `Builds ${listNames(d.names)}.`,
      depth: 1,
      cite: dedupeAnchors(d.anchors).slice(0, 8),
    }))
    .sort((a, b) => b.cite.length - a.cite.length || a.label.localeCompare(b.label));
}

export function targetName(cx: QueryContext, target: Target): string {
  if (target.kind === "entity") {
    const e = cx.byId.get(target.id);
    return e ? displayName(e) : target.id;
  }
  return target.path;
}

const TYPE_WORDS: Record<EntityType, [string, string]> = {
  feature: ["feature", "features"],
  requirement: ["requirement", "requirements"],
  task: ["task", "tasks"],
  component: ["component", "components"],
  "ui-component": ["design component", "design components"],
  decision: ["decision", "decisions"],
  milestone: ["milestone", "milestones"],
  event: ["progress entry", "progress entries"],
};

function summarize(
  name: string,
  target: Target,
  seeds: number,
  affected: Reached[],
  docs: number,
  code: number,
): string {
  if (!seeds) {
    return target.kind === "code"
      ? `No doc statement was matched to ${name}, so nothing in the docs is known to depend on it.`
      : target.kind === "doc"
        ? `${name} defines nothing in the project model.${docs ? ` ${plural(docs, "doc")} link to it.` : ""}`
        : `${name} is not in the project model.`;
  }
  const counts = TYPE_GROUPS.map(([type]) => {
    const n = affected.filter((r) => r.entity.type === type).length;
    return n ? `${n} ${TYPE_WORDS[type][n === 1 ? 0 : 1]}` : "";
  }).filter(Boolean);
  const what =
    target.kind === "entity"
      ? `Changing ${name}`
      : target.kind === "doc"
        ? `Changing ${name} (${plural(seeds, "item")} defined there)`
        : `Changing ${name} (${plural(seeds, "doc statement")} matched to it)`;
  const reach = counts.length
    ? `affects ${listNames(counts, 6)}`
    : "affects nothing else in the model";
  const review = [docs ? plural(docs, "doc") : "", code ? plural(code, "code file") : ""].filter(
    Boolean,
  );
  return `${what} ${reach}.${review.length ? ` Review ${review.join(" and ")}.` : ""}`;
}
