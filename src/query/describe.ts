/**
 * Plain lookups: entities of a kind (in a status, within a feature or milestone), and everything
 * known about one entity, doc or source file.
 */
import type { Entity, EntityType, RelationType, WorkStatus } from "../model/types.js";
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
import { inScope } from "./gaps.js";
import type { Answer, AnswerGroup, AnswerItem, Target } from "./types.js";

export const TYPE_NAMES: Record<EntityType, [string, string]> = {
  feature: ["feature", "features"],
  requirement: ["requirement", "requirements"],
  task: ["task", "tasks"],
  component: ["component", "components"],
  "ui-component": ["design component", "design components"],
  decision: ["decision", "decisions"],
  milestone: ["milestone", "milestones"],
  event: ["progress entry", "progress entries"],
};

const TYPE_ORDER: EntityType[] = [
  "feature",
  "requirement",
  "component",
  "ui-component",
  "decision",
  "milestone",
  "task",
  "event",
];

export const STATUS_NAMES: Record<WorkStatus, string> = {
  done: "done",
  "in-progress": "in progress",
  planned: "planned",
  open: "not done",
  unknown: "without a status",
};

const STATUS_ORDER: WorkStatus[] = ["in-progress", "open", "planned", "done", "unknown"];

const docOrder = (a: Entity, b: Entity) => {
  const x = a.sources[0]?.anchor;
  const y = b.sources[0]?.anchor;
  return (x?.path ?? "").localeCompare(y?.path ?? "") || (x?.startLine ?? 0) - (y?.startLine ?? 0);
};

/** Entities of a kind, in some statuses, within a feature or milestone (or connected to it). */
export function list(
  cx: QueryContext,
  q: { type?: EntityType; status?: WorkStatus[]; scope?: string },
): Answer {
  const scope = q.scope ? cx.byId.get(q.scope) : undefined;
  let pool = cx.model.entities;
  if (scope) {
    const near = new Set(inScope(cx, scope.id).map((e) => e.id));
    for (const r of cx.out.get(scope.id) ?? []) near.add(r.target);
    for (const r of cx.in.get(scope.id) ?? []) near.add(r.source);
    pool = pool.filter((e) => near.has(e.id));
  }
  const types = q.type ? [q.type] : TYPE_ORDER.filter((t) => t !== "event");
  const items = pool
    .filter((e) => types.includes(e.type) && (!q.status || q.status.includes(e.status)))
    .sort(docOrder);

  const groups: AnswerGroup[] = [];
  if (q.type) {
    for (const s of STATUS_ORDER) {
      const here = items.filter((e) => e.status === s);
      if (here.length)
        groups.push(
          group(
            s,
            capital(STATUS_NAMES[s]),
            here.map((e) => listItem(cx, e, scope?.id)),
          ),
        );
    }
  } else {
    for (const t of types) {
      const here = items.filter((e) => e.type === t);
      if (here.length)
        groups.push(
          group(
            t,
            capital(TYPE_NAMES[t][1]),
            here.map((e) => listItem(cx, e, scope?.id)),
          ),
        );
    }
  }

  const noun = q.type ? TYPE_NAMES[q.type] : (["item", "items"] as [string, string]);
  const where = !scope
    ? ""
    : CONTAINERS.has(scope.type)
      ? ` in ${displayName(scope)}`
      : ` connected to ${displayName(scope)}`;
  const status = q.status ? ` ${q.status.map((s) => STATUS_NAMES[s]).join(" or ")}` : "";
  let summary: string;
  if (!items.length) {
    summary = `No ${noun[1]}${where} are${status || " in the docs"}.`;
  } else if (q.status) {
    summary = `${plural(items.length, noun[0], noun[1])}${where} ${items.length === 1 ? "is" : "are"}${status}.`;
  } else {
    const parts = groups.map((g) => `${g.total} ${g.title.toLowerCase()}`);
    summary = `There ${items.length === 1 ? "is" : "are"} ${plural(items.length, noun[0], noun[1])}${where}${groups.length > 1 ? `: ${listNames(parts, 5)}` : ""}.`;
  }
  return {
    query: { kind: "list", ...q },
    summary,
    focus: scope ? [{ kind: "entity", id: scope.id }] : [],
    groups,
    highlight: { entities: items.map((e) => e.id), relations: [] },
  };
}

/** Things that hold others: a list "in" them; for anything else, a list of what it connects to. */
const CONTAINERS = new Set<EntityType>(["feature", "milestone", "requirement"]);

/** An item of a list; the milestone or feature the list is about is not repeated on each line. */
function listItem(cx: QueryContext, e: Entity, scopeId?: string): AnswerItem {
  const owner = (cx.out.get(e.id) ?? []).find(
    (r) => r.type === "part_of" || r.type === "tracks" || r.type === "scheduled_in",
  );
  const o = owner ? cx.byId.get(owner.target) : undefined;
  const status = e.status === "unknown" ? "" : `${capital(STATUS_NAMES[e.status])}.`;
  const progress = e.progress?.total
    ? ` ${e.progress.done} of ${e.progress.total} ${e.progress.of ?? "items"} done.`
    : "";
  const of =
    o && o.id !== scopeId
      ? ` ${owner!.type === "scheduled_in" ? "Planned in" : "Part of"} ${displayName(o)}.`
      : "";
  const why = `${status}${progress}${of}`.trim() || `A ${TYPE_NAMES[e.type][0]}.`;
  return entityItem(cx, e, why, 1);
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

/** Everything known about a target: where it is described, its connections, its checks. */
export function about(cx: QueryContext, target: Target): Answer {
  const base = { query: { kind: "about" as const, target }, focus: [target] };
  if (target.kind === "entity") {
    const e = cx.byId.get(target.id);
    if (!e) {
      return {
        ...base,
        summary: `${target.id} is not in the project model.`,
        groups: [],
        highlight: { entities: [], relations: [] },
      };
    }
    return { ...base, ...aboutEntity(cx, e) };
  }
  if (target.kind === "doc") return { ...base, ...aboutDoc(cx, target.path) };
  return { ...base, ...aboutCode(cx, target.path) };
}

type Body = Pick<Answer, "summary" | "groups" | "highlight">;

function aboutEntity(cx: QueryContext, e: Entity): Body {
  const name = displayName(e);
  const described: AnswerItem[] = e.sources.map((s) => ({
    ref: { kind: "doc", path: s.anchor.path },
    label: s.anchor.path,
    why: capital(s.evidence.replace(/\.$/, "")) + ".",
    depth: 0,
    cite: [s.anchor],
  }));

  const connected: AnswerItem[] = [];
  const relations: string[] = [];
  for (const [dir, rels] of [
    ["out", cx.out.get(e.id) ?? []],
    ["in", cx.in.get(e.id) ?? []],
  ] as const) {
    for (const r of rels) {
      const other = cx.byId.get(dir === "out" ? r.target : r.source);
      if (!other) continue;
      relations.push(r.id);
      connected.push(
        entityItem(
          cx,
          other,
          // The item is the other end: "Used by Authentication", "Uses API server".
          `${VERBS[r.type][dir === "out" ? "in" : "out"]} ${name}.`,
          1,
          r.sources[0] ? [r.sources[0].anchor] : [],
        ),
      );
    }
  }

  const checks: AnswerItem[] = (cx.findings.get(e.id) ?? []).map((f) => {
    const code = f.evidence.find((ev) => ev.kind !== "doc");
    const ref: Target = code
      ? { kind: "code", path: code.anchor.path }
      : { kind: "doc", path: (f.evidence[0]?.anchor ?? f.claim.anchor).path };
    return {
      ref,
      label: f.evidence.map((ev) => ev.label).join(", ") || f.claim.text,
      check: f.status,
      why: f.message,
      depth: 1,
      cite: dedupeAnchors([f.claim.anchor, ...f.evidence.map((ev) => ev.anchor)]),
    };
  });

  const groups: AnswerGroup[] = [];
  if (described.length) groups.push(group("described", "Described in", described));
  if (connected.length) groups.push(group("connected", "Connected to", connected));
  if (checks.length) groups.push(group("checks", "Checked against the code", checks));

  const status = e.status === "unknown" ? "" : `, ${STATUS_NAMES[e.status]}`;
  const docs = new Set(e.sources.map((s) => s.anchor.path));
  const top = cx.findings.get(e.id)?.[0];
  const summary = [
    `${name} is a ${TYPE_NAMES[e.type][0]}${status}, described in ${listNames([...docs])}.`,
    connected.length ? `It has ${plural(connected.length, "connection")}.` : "",
    top ? top.message : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { summary, groups, highlight: { entities: [e.id], relations } };
}

function aboutDoc(cx: QueryContext, path: string): Body {
  const defined = cx.model.entities
    .filter((e) => e.sources[0]?.anchor.path === path)
    .sort(docOrder)
    .map((e) => entityItem(cx, e, `A ${TYPE_NAMES[e.type][0]} defined here.`, 1));
  const linkItem = (other: string, why: string, cite: SourceAnchor[]): AnswerItem => ({
    ref: { kind: "doc", path: other },
    label: other,
    why,
    depth: 1,
    cite: cite.slice(0, 6),
  });
  const out = cx.graph.edges
    .filter((g) => g.source === path && cx.docTitles.has(g.target))
    .map((g) =>
      linkItem(
        g.target,
        "Linked from this doc.",
        g.links.map((l) => l.anchor),
      ),
    );
  const into = cx.graph.edges
    .filter((g) => g.target === path && g.source !== path)
    .map((g) =>
      linkItem(
        g.source,
        "Links to this doc.",
        g.links.map((l) => l.anchor),
      ),
    );
  const alerts = cx.verification.findings
    .filter(
      (f) =>
        f.claim.anchor.path === path &&
        (f.status === "contradicted" || f.status === "missing" || f.status === "stale"),
    )
    .map((f): AnswerItem => ({
      ref: { kind: "doc", path },
      label: f.claim.text,
      check: f.status,
      why: f.message,
      depth: 0,
      cite: dedupeAnchors([f.claim.anchor, ...f.evidence.map((ev) => ev.anchor)]),
    }));
  const groups: AnswerGroup[] = [];
  if (defined.length) groups.push(group("defined", "Defined here", defined));
  if (alerts.length) groups.push(group("alerts", "Discrepancies", alerts));
  if (into.length) groups.push(group("linked-from", "Linked from", into));
  if (out.length) groups.push(group("links-to", "Links to", out));
  const title = cx.docTitles.get(path);
  const summary = [
    `${path}${title && title !== path ? ` (“${title}”)` : ""} defines ${plural(defined.length, "item")} of the project model.`,
    into.length ? `${plural(into.length, "doc")} link${into.length === 1 ? "s" : ""} to it.` : "",
    alerts.length
      ? `${plural(alerts.length, "line")} disagree${alerts.length === 1 ? "s" : ""} with the code or another doc.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    summary,
    groups,
    highlight: {
      entities: defined.flatMap((i) => (i.ref.kind === "entity" ? [i.ref.id] : [])),
      relations: [],
    },
  };
}

function aboutCode(cx: QueryContext, path: string): Body {
  const statements: AnswerItem[] = [];
  const naming: AnswerItem[] = [];
  for (const f of cx.verification.findings) {
    const here = f.evidence.filter((ev) => ev.kind !== "doc" && ev.anchor.path === path);
    if (!here.length) continue;
    const e = f.claim.entityId ? cx.byId.get(f.claim.entityId) : undefined;
    const cite = dedupeAnchors([f.claim.anchor, ...here.map((h) => h.anchor)]);
    if (f.kind === "path") {
      naming.push({
        ref: { kind: "doc", path: f.claim.anchor.path },
        label: f.claim.text,
        check: f.status,
        why: f.message,
        depth: 1,
        cite,
      });
    } else if (e) {
      statements.push({ ...entityItem(cx, e, f.message, 1, cite.slice(1)), check: f.status });
    } else {
      statements.push({
        ref: { kind: "doc", path: f.claim.anchor.path },
        label: f.claim.text,
        check: f.status,
        why: f.message,
        depth: 1,
        cite,
      });
    }
  }
  const groups: AnswerGroup[] = [];
  if (statements.length)
    groups.push(group("statements", "Doc statements matched to it", statements));
  if (naming.length) groups.push(group("named", "Docs that name it", naming));
  const summary =
    statements.length + naming.length
      ? `${path} is tied to ${plural(statements.length, "doc statement")}${naming.length ? ` and named in ${plural(naming.length, "doc line")}` : ""}.`
      : `No doc statement points at ${path}.`;
  return {
    summary,
    groups,
    highlight: {
      entities: statements.flatMap((i) => (i.ref.kind === "entity" ? [i.ref.id] : [])),
      relations: [],
    },
  };
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
