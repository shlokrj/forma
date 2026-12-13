import type { Entity, Relation, RelationType, SourceAnchor } from "./api";
import type { ArchGraph } from "./archGraph";
import { displayName } from "./model";

/** One stop of the guided tour of the architecture. */
export interface TourStep {
  id: string;
  title: string;
  /** One or two plain sentences: what this part is and how it connects. */
  text: string;
  /** What the doc itself says about it, quoted, when it says something. */
  quote?: { text: string; anchor: SourceAnchor };
  /** Entities to bring into view and light up. */
  focus: string[];
  /** Relations to animate, in the direction they point. */
  flow: string[];
  /** Where the step comes from. */
  cite: SourceAnchor[];
}

const VERB: Partial<Record<RelationType, string>> = {
  depends_on: "uses",
  designed_in: "is designed with",
  decided_by: "follows the decision",
};

const KIND: Record<string, [string, string]> = {
  component: ["component", "components"],
  "ui-component": ["design component", "design components"],
  decision: ["decision", "decisions"],
  feature: ["feature", "features"],
};

/** Most tour stops before the rest is summed up in one. */
const MAX_STOPS = 12;

/** Each cited line once, in order. */
function uniq(anchors: SourceAnchor[]): SourceAnchor[] {
  const seen = new Set<string>();
  return anchors.filter((a) => {
    const k = `${a.path}:${a.startLine}`;
    return !seen.has(k) && (seen.add(k), true);
  });
}

const count = (n: number, type: string) => `${n} ${KIND[type]![n === 1 ? 0 : 1]}`;

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 4) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

/**
 * A walk through the architecture: an overview, then from the components nothing uses, along what
 * each one uses, to the decisions behind them; then the features that rely on them. Every stop
 * says only what the docs say, and cites where.
 */
export function architectureTour(graph: ArchGraph, from: "docs" | "code" = "docs"): TourStep[] {
  const code = from === "code";
  const byId = new Map(graph.entities.map((e) => [e.id, e]));
  const out = new Map<string, Relation[]>();
  const into = new Map<string, Relation[]>();
  for (const r of graph.relations) {
    out.set(r.source, [...(out.get(r.source) ?? []), r]);
    into.set(r.target, [...(into.get(r.target) ?? []), r]);
  }
  const name = (id: string) => {
    const e = byId.get(id);
    return e ? displayName(e) : id;
  };
  const core = graph.entities.filter((e) => e.type !== "feature");
  const features = graph.entities.filter((e) => e.type === "feature");
  if (!core.length) return [];

  const steps: TourStep[] = [];
  const types = ["component", "ui-component", "decision"].filter((t) =>
    core.some((e) => e.type === t),
  );
  const services = core.filter((e) => e.attrs.kind === "service");
  const parts = core.filter((e) => e.attrs.kind !== "service");
  steps.push({
    id: "overview",
    title: "The big picture",
    text: code
      ? `The code splits into ${parts.length} ${parts.length === 1 ? "part" : "parts"}, one for each main folder` +
        `${services.length ? `, and talks to ${list(services.map((e) => e.name))}` : ""}. ` +
        "Read the map left to right: an arrow points from a part to what it imports or uses."
      : `The docs describe ${list(types.map((t) => count(core.filter((e) => e.type === t).length, t)))}` +
        `${features.length ? `, and ${count(features.length, "feature")} that rely on them` : ""}. ` +
        "Read the map left to right: an arrow points from something to what it uses.",
    focus: graph.entities.map((e) => e.id),
    flow: [],
    cite: [],
  });

  // Start where nothing points in: components that no other component uses.
  const isCore = (id: string) => byId.get(id)?.type !== "feature";
  const starts = core.filter(
    (e) =>
      e.type === "component" &&
      (out.get(e.id)?.length ?? 0) > 0 &&
      !(into.get(e.id) ?? []).some((r) => isCore(r.source)),
  );
  // Breadth first from each start, so what a component uses comes soon after it. Components in a
  // cycle have no start; they are walked from in model order once the starts are done.
  const seen = new Set<string>();
  const walked: TourStep[] = [];
  const roots = [...starts, ...core.filter((e) => (out.get(e.id)?.length ?? 0) > 0)];
  for (const root of roots) {
    const queue = [root.id];
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const rels = (out.get(id) ?? []).filter((r) => isCore(r.target));
      if (!rels.length) continue;
      walked.push(stop(byId.get(id)!, rels, starts.includes(byId.get(id)!), name, code && byId));
      queue.push(...rels.map((r) => r.target));
    }
  }
  steps.push(...walked.slice(0, MAX_STOPS));
  if (walked.length > MAX_STOPS) {
    const rest = walked.slice(MAX_STOPS);
    steps.push({
      id: "rest",
      title: "And the rest",
      text: `${rest.length} more parts connect the same way. Click any card to see what it uses and what uses it.`,
      focus: rest.flatMap((s) => s.focus),
      flow: rest.flatMap((s) => s.flow),
      cite: [],
    });
  }

  if (features.length) {
    const rels = features.flatMap((f) => out.get(f.id) ?? []);
    const used = [...new Set(rels.map((r) => r.target))];
    const one = features.length === 1;
    steps.push({
      id: "features",
      title: one ? `What ${name(features[0]!.id)} relies on` : "What the features rely on",
      text: features
        .map((f) => {
          const byVerb = new Map<string, string[]>();
          for (const r of out.get(f.id) ?? []) {
            const v = VERB[r.type] ?? "uses";
            byVerb.set(v, [...(byVerb.get(v) ?? []), name(r.target)]);
          }
          const parts = [...byVerb.entries()].map(([v, ns]) => `${v} ${list(ns)}`);
          return `${name(f.id)} ${parts.join(" and ")}.`;
        })
        .slice(0, 6)
        .join(" "),
      focus: [...features.map((f) => f.id), ...used],
      flow: rels.map((r) => r.id),
      cite: uniq(rels.flatMap((r) => (r.sources[0] ? [r.sources[0].anchor] : []))).slice(0, 6),
    });
  }

  const loose = core.filter((e) => !out.has(e.id) && !into.has(e.id));
  if (loose.length) {
    steps.push({
      id: "loose",
      title: code ? "Standing apart" : "Not connected yet",
      text: code
        ? `${list(loose.map((e) => displayName(e)))} ${loose.length === 1 ? "stands" : "stand"} apart: nothing here imports ${loose.length === 1 ? "it, and it imports" : "them, and they import"} nothing from the rest.`
        : `${list(loose.map((e) => displayName(e)))} ${loose.length === 1 ? "is" : "are"} described, but no doc says what ${loose.length === 1 ? "it uses or what uses it" : "they use or what uses them"}.`,
      focus: loose.map((e) => e.id),
      flow: [],
      cite: loose.flatMap((e) => (e.sources[0] ? [e.sources[0].anchor] : [])).slice(0, 6),
    });
  }
  return steps;
}

function stop(
  e: Entity,
  rels: Relation[],
  isStart: boolean,
  name: (id: string) => string,
  /** Read from the code: parts import parts and use services. */
  code: false | Map<string, Entity> = false,
): TourStep {
  const byVerb = new Map<string, string[]>();
  for (const r of rels) {
    const v = code
      ? code.get(r.target)?.attrs.kind === "service"
        ? "uses"
        : "imports"
      : (VERB[r.type] ?? "uses");
    byVerb.set(v, [...(byVerb.get(v) ?? []), name(r.target)]);
  }
  const what = [...byVerb.entries()].map(([v, ns]) => `${v} ${list(ns)}`).join(", and ");
  const lead = isStart
    ? `Nothing else in the ${code ? "code imports" : "docs uses"} ${displayName(e)}, so start here. `
    : "";
  const detail = e.items[0] ?? null;
  const fact = e.facts[0] ?? null;
  return {
    id: `stop:${e.id}`,
    title: displayName(e),
    text: `${lead}${displayName(e)} ${what}.`,
    ...(detail
      ? { quote: { text: detail.text, anchor: detail.anchor } }
      : fact
        ? { quote: { text: `${fact.key}: ${fact.value}`, anchor: fact.anchor } }
        : {}),
    focus: [e.id, ...rels.map((r) => r.target)],
    flow: rels.map((r) => r.id),
    cite: uniq([
      ...(e.sources[0] ? [e.sources[0].anchor] : []),
      ...rels.flatMap((r) => (r.sources[0] ? [r.sources[0].anchor] : [])),
    ]).slice(0, 6),
  };
}
