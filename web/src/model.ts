import type {
  DocKind,
  Entity,
  EntityType,
  EventItem,
  ProjectModel,
  Relation,
  RelationType,
} from "./api";
import { viewForEntity, type View } from "./route";

/** Lookups over the project model. */
export interface ModelIndex {
  model: ProjectModel;
  byId: Map<string, Entity>;
  out: Map<string, Relation[]>;
  in: Map<string, Relation[]>;
}

export function indexModel(model: ProjectModel): ModelIndex {
  const byId = new Map(model.entities.map((e) => [e.id, e]));
  const out = new Map<string, Relation[]>();
  const inc = new Map<string, Relation[]>();
  const push = (m: Map<string, Relation[]>, k: string, r: Relation) => {
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  };
  for (const r of model.relations) {
    push(out, r.source, r);
    push(inc, r.target, r);
  }
  return { model, byId, out, in: inc };
}

/** Entities linked from `id` (dir "out") or to `id` (dir "in") by relations of the given types. */
export function linked(
  ix: ModelIndex,
  id: string,
  types: RelationType[],
  dir: "out" | "in",
): Entity[] {
  const rels = (dir === "out" ? ix.out : ix.in).get(id) ?? [];
  const seen = new Set<string>();
  const result: Entity[] = [];
  for (const r of rels) {
    if (!types.includes(r.type)) continue;
    const other = ix.byId.get(dir === "out" ? r.target : r.source);
    if (other && !seen.has(other.id)) {
      seen.add(other.id);
      result.push(other);
    }
  }
  return result;
}

const relation = (ix: ModelIndex, from: string, to: string, type?: RelationType) =>
  (ix.out.get(from) ?? []).find((r) => r.target === to && (!type || r.type === type));

export interface TrackedTask {
  task: Entity;
  milestone: Entity | null;
}

export interface WorkspaceEvent {
  event: Entity;
  /** The bullet points that mention this feature or one of its requirements. */
  items: EventItem[];
}

export interface FeatureWorkspace {
  feature: Entity;
  /** Every doc that says something about the feature. */
  docs: string[];
  requirements: { requirement: Entity; tasks: TrackedTask[]; mentionedIn: Entity[] }[];
  /** Tasks that track the feature itself (not one of its requirements). */
  tasks: TrackedTask[];
  milestones: Entity[];
  designs: Entity[];
  components: { component: Entity; decisions: Entity[]; evidence: string }[];
  decisions: Entity[];
  events: WorkspaceEvent[];
  related: Entity[];
}

const docsOf = (entities: Entity[]) => entities.flatMap((e) => e.sources.map((s) => s.anchor.path));

/** Everything the docs say about one feature, gathered from the model. */
export function featureWorkspace(ix: ModelIndex, id: string): FeatureWorkspace | null {
  const feature = ix.byId.get(id);
  if (!feature || feature.type !== "feature") return null;

  const withMilestone = (task: Entity): TrackedTask => ({
    task,
    milestone: linked(ix, task.id, ["scheduled_in"], "out")[0] ?? null,
  });

  const requirementEntities = linked(ix, id, ["part_of"], "in");
  const requirements = requirementEntities.map((requirement) => ({
    requirement,
    tasks: linked(ix, requirement.id, ["tracks"], "in").map(withMilestone),
    mentionedIn: linked(ix, requirement.id, ["mentions"], "in"),
  }));
  const tasks = linked(ix, id, ["tracks"], "in").map(withMilestone);
  const allTasks = [...requirements.flatMap((r) => r.tasks), ...tasks];
  const milestones = [
    ...new Map(
      allTasks.filter((t) => t.milestone).map((t) => [t.milestone!.id, t.milestone!]),
    ).values(),
  ].sort((a, b) => Number(a.attrs.order ?? 0) - Number(b.attrs.order ?? 0));

  const components = linked(ix, id, ["depends_on"], "out").map((component) => ({
    component,
    decisions: linked(ix, component.id, ["decided_by"], "out"),
    evidence: relation(ix, id, component.id, "depends_on")?.sources[0]?.evidence ?? "",
  }));
  const designs = linked(ix, id, ["designed_in"], "out");
  const decisions = linked(ix, id, ["decided_by"], "out");

  // Progress entries that mention the feature or any of its requirements.
  const eventMap = new Map<string, WorkspaceEvent>();
  for (const target of [feature, ...requirementEntities]) {
    for (const r of ix.in.get(target.id) ?? []) {
      if (r.type !== "mentions") continue;
      const event = ix.byId.get(r.source);
      if (!event) continue;
      const lines = new Set(r.sources.map((s) => s.anchor.startLine));
      const entry = eventMap.get(event.id) ?? { event, items: [] };
      for (const item of event.items)
        if (lines.has(item.anchor.startLine) && !entry.items.includes(item)) entry.items.push(item);
      eventMap.set(event.id, entry);
    }
  }
  const events = [...eventMap.values()].sort((a, b) =>
    (b.event.attrs.date ?? "").localeCompare(a.event.attrs.date ?? ""),
  );

  const related = [
    ...linked(ix, id, ["references"], "out"),
    ...linked(ix, id, ["references"], "in"),
  ];

  const docs = [
    ...new Set([
      ...docsOf([feature, ...requirementEntities, ...designs, ...decisions]),
      ...docsOf(allTasks.map((t) => t.task)),
      ...docsOf(components.map((c) => c.component)),
      ...docsOf(events.map((e) => e.event)),
    ]),
  ];

  return {
    feature,
    docs,
    requirements,
    tasks,
    milestones,
    designs,
    components,
    decisions,
    events,
    related,
  };
}

export interface Reach {
  entity: Entity;
  /** 1 for direct neighbours, 2 for theirs, … */
  depth: number;
}

/** Relations along which a change spreads: from the target to whatever points at it. */
export const IMPACT_TYPES: RelationType[] = ["depends_on", "designed_in", "decided_by"];

function walk(ix: ModelIndex, start: string, dir: "out" | "in"): Reach[] {
  const seen = new Map<string, number>([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const id = queue.shift()!;
    const depth = seen.get(id)!;
    for (const next of linked(ix, id, IMPACT_TYPES, dir)) {
      if (seen.has(next.id)) continue;
      seen.set(next.id, depth + 1);
      queue.push(next.id);
    }
  }
  seen.delete(start);
  return [...seen.entries()].map(([id, depth]) => ({ entity: ix.byId.get(id)!, depth }));
}

/** What depends on `id` (and would be affected by changing it), and what it depends on. */
export function impact(ix: ModelIndex, id: string): { dependents: Reach[]; dependencies: Reach[] } {
  return { dependents: walk(ix, id, "in"), dependencies: walk(ix, id, "out") };
}

export interface TimelineMilestone {
  milestone: Entity;
  tasks: { task: Entity; tracks: Entity[] }[];
}

export interface Timeline {
  milestones: TimelineMilestone[];
  /** Progress entries, newest first. Undated entries come last in doc order. */
  events: TimelineEvent[];
}

export interface TimelineEvent {
  event: Entity;
  mentions: Entity[];
  /** Each bullet of the entry with the entities it mentions. */
  items: { item: EventItem; mentions: Entity[] }[];
}

function eventItems(ix: ModelIndex, event: Entity): TimelineEvent["items"] {
  const byLine = new Map<number, Entity[]>();
  for (const r of ix.out.get(event.id) ?? []) {
    if (r.type !== "mentions") continue;
    const target = ix.byId.get(r.target);
    if (!target) continue;
    for (const s of r.sources) {
      const list = byLine.get(s.anchor.startLine) ?? [];
      if (!list.includes(target)) list.push(target);
      byLine.set(s.anchor.startLine, list);
    }
  }
  return event.items.map((item) => ({ item, mentions: byLine.get(item.anchor.startLine) ?? [] }));
}

export function timeline(ix: ModelIndex): Timeline {
  const milestones = ix.model.entities
    .filter((e) => e.type === "milestone")
    .map((milestone, i) => ({ milestone, i }))
    .sort(
      (a, b) =>
        a.milestone.sources[0]!.anchor.path.localeCompare(b.milestone.sources[0]!.anchor.path) ||
        Number(a.milestone.attrs.order ?? a.i) - Number(b.milestone.attrs.order ?? b.i),
    )
    .map(({ milestone }) => ({
      milestone,
      tasks: linked(ix, milestone.id, ["scheduled_in"], "in").map((task) => ({
        task,
        tracks: linked(ix, task.id, ["tracks"], "out"),
      })),
    }));

  const events = ix.model.entities
    .filter((e) => e.type === "event")
    .map((event, i) => ({ event, i }))
    .sort((a, b) => {
      const da = a.event.attrs.date ?? "";
      const db = b.event.attrs.date ?? "";
      if (da && db) return db.localeCompare(da);
      if (da || db) return da ? -1 : 1;
      return a.i - b.i;
    })
    .map(({ event }) => ({
      event,
      mentions: linked(ix, event.id, ["mentions"], "out"),
      items: eventItems(ix, event),
    }));

  return { milestones, events };
}

/**
 * Entity names as written in the docs, with a capital first letter when the first word is
 * an ordinary lower-case word ("use Postgres" → "Use Postgres", but "v0.1" and "iOS app" stay).
 */
export function displayName(e: Entity): string {
  const first = e.name.split(/\s/, 1)[0] ?? "";
  if (!/^[a-z]+$/.test(first)) return e.name;
  return e.name[0]!.toUpperCase() + e.name.slice(1);
}

const VERBS: Record<RelationType, { out: string; in: string }> = {
  part_of: { out: "Part of", in: "Includes" },
  scheduled_in: { out: "Planned in", in: "Plans" },
  depends_on: { out: "Uses", in: "Used by" },
  designed_in: { out: "Designed in", in: "Design for" },
  decided_by: { out: "Decided by", in: "Decides" },
  tracks: { out: "Tracks", in: "Tracked by" },
  mentions: { out: "Mentions", in: "Mentioned in" },
  references: { out: "Links to", in: "Linked from" },
};

export interface Connection {
  entity: Entity;
  relation: Relation;
}

/** Every direct relation of an entity, grouped under a verb such as "Uses" or "Used by". */
export function connections(ix: ModelIndex, id: string): { verb: string; items: Connection[] }[] {
  const groups = new Map<string, Connection[]>();
  const add = (verb: string, c: Connection) => {
    const list = groups.get(verb);
    if (!list) groups.set(verb, [c]);
    else if (!list.some((x) => x.entity.id === c.entity.id)) list.push(c);
  };
  for (const r of ix.out.get(id) ?? []) {
    const entity = ix.byId.get(r.target);
    if (entity) add(VERBS[r.type].out, { entity, relation: r });
  }
  for (const r of ix.in.get(id) ?? []) {
    const entity = ix.byId.get(r.source);
    if (entity) add(VERBS[r.type].in, { entity, relation: r });
  }
  return [...groups.entries()].map(([verb, items]) => ({ verb, items }));
}

export interface Destination {
  view: View;
  entity: string;
}

/**
 * Where an entity is best shown. Requirements open in their feature, roadmap tasks on the
 * timeline, loose tasks in the feature they track. Null means "open its source line".
 */
export function entityRoute(ix: ModelIndex, e: Entity): Destination | null {
  if (e.type === "requirement") {
    const feature = linked(ix, e.id, ["part_of"], "out").find((f) => f.type === "feature");
    return feature ? { view: "features", entity: feature.id } : null;
  }
  if (e.type === "task") {
    if (linked(ix, e.id, ["scheduled_in"], "out").length) return { view: "timeline", entity: e.id };
    const tracked = linked(ix, e.id, ["tracks"], "out")[0];
    return tracked ? entityRoute(ix, tracked) : null;
  }
  const view = viewForEntity(e.type);
  return view ? { view, entity: e.id } : null;
}

/** The view each kind of doc is best seen in. */
const DOC_VIEWS: Partial<Record<DocKind, View>> = {
  spec: "features",
  roadmap: "timeline",
  plan: "timeline",
  progress: "timeline",
  changelog: "timeline",
  architecture: "architecture",
  "design-system": "architecture",
  adr: "architecture",
};

/** Within a view, which entity types make the best starting point. */
const LEAD_TYPES: Record<View, EntityType[]> = {
  overview: [],
  docs: [],
  features: ["feature", "requirement"],
  timeline: ["milestone", "event", "task"],
  architecture: ["component", "ui-component", "decision"],
  checks: [],
  ask: [],
};

/**
 * The model view that shows what a doc describes, with the entity to start from: a spec opens
 * on its first feature, a roadmap on its first milestone. Null when the doc adds nothing.
 */
export function docRoute(ix: ModelIndex, path: string, kind: DocKind): Destination | null {
  const destinations = ix.model.entities
    .filter((e) => e.sources.some((s) => s.anchor.path === path))
    .map((e) => ({ e, d: entityRoute(ix, e) }))
    .filter((x): x is { e: Entity; d: Destination } => x.d !== null);
  if (destinations.length === 0) return null;

  // The doc kind's own view if the doc contributes to it, else the view it contributes most to.
  const counts = new Map<View, number>();
  for (const { d } of destinations) counts.set(d.view, (counts.get(d.view) ?? 0) + 1);
  const preferred = DOC_VIEWS[kind];
  const view =
    preferred && counts.has(preferred)
      ? preferred
      : [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];

  const inView = destinations.filter((x) => x.d.view === view);
  const lead = LEAD_TYPES[view];
  const rank = (e: Entity) => (lead.includes(e.type) ? lead.indexOf(e.type) : lead.length);
  const best = inView.reduce((a, b) => (rank(b.e) < rank(a.e) ? b : a));
  return best.d;
}

/** How closely each relation ties two things, closest first, for finding your place elsewhere. */
const NEAR: RelationType[] = [
  "part_of",
  "tracks",
  "scheduled_in",
  "depends_on",
  "designed_in",
  "decided_by",
  "mentions",
  "references",
];

/**
 * What to show in another view so you keep your place: the thing itself if that view can show
 * it, else the nearest thing it can, through the closest ties first (a feature's components in
 * the architecture, the roadmap task that tracks it on the timeline). Null when nothing near is
 * shown there.
 */
export function carryPlace(
  ix: ModelIndex,
  id: string,
  canShow: (e: Entity) => boolean,
  depth = 2,
): string | null {
  const start = ix.byId.get(id);
  if (!start) return null;
  if (canShow(start)) return id;
  const seen = new Set([id]);
  let frontier = [id];
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: { id: string; rank: number }[] = [];
    for (const at of frontier) {
      const rels = [
        ...(ix.out.get(at) ?? []).map((r) => ({ r, other: r.target })),
        ...(ix.in.get(at) ?? []).map((r) => ({ r, other: r.source })),
      ];
      for (const { r, other } of rels) {
        if (seen.has(other)) continue;
        seen.add(other);
        next.push({ id: other, rank: NEAR.indexOf(r.type) });
      }
    }
    next.sort((a, b) => a.rank - b.rank);
    const hit = next.find((n) => {
      const e = ix.byId.get(n.id);
      return e && canShow(e);
    });
    if (hit) return hit.id;
    frontier = next.map((n) => n.id);
  }
  return null;
}
