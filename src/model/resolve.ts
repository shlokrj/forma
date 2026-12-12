import type { DocLink, Section } from "../parse/types.js";
import { extractDoc, type Candidate, type DocExtraction, type ExtractInputDoc } from "./extract.js";
import { extractFromReading } from "./reading.js";
import type { DocReading } from "../reader/types.js";
import { titleSubject } from "./folders.js";
import { cleanName, mentions, setSimilarity, slug, tokenSet } from "./normalize.js";
import type {
  Entity,
  EntitySource,
  EntityType,
  ProjectModel,
  Relation,
  RelationType,
} from "./types.js";

/** Types whose mentions in different docs are merged into one entity. */
const MERGEABLE = new Set<EntityType>(["feature", "component", "ui-component", "milestone"]);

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

const INDEX_FILES = ["README.md", "readme.md", "index.md", "README.mdx", "index.mdx"];

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    const p = this.parent.get(x) ?? x;
    if (p === x) return x;
    const root = this.find(p);
    this.parent.set(x, root);
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

const namesOf = (c: Candidate) => [c.name, ...c.aliases];

/** Index items by token so only items sharing a word are ever compared. */
function tokenIndex<T>(items: T[], tokensOf: (item: T) => Set<string>[]): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items)
    for (const set of tokensOf(item))
      for (const t of set) {
        const list = index.get(t);
        if (list) {
          if (list[list.length - 1] !== item) list.push(item);
        } else index.set(t, [item]);
      }
  return index;
}

/** Items that share at least one token with `sets`. */
function neighbours<T>(index: Map<string, T[]>, sets: Set<string>[]): Set<T> {
  const out = new Set<T>();
  for (const set of sets) for (const t of set) for (const item of index.get(t) ?? []) out.add(item);
  return out;
}

/** Combine independent confidences: more sources, more certainty. */
const combine = (values: number[]) =>
  Math.round(Math.min(0.99, 1 - values.reduce((p, c) => p * (1 - c), 1)) * 100) / 100;

function relationTypeFor(from: EntityType, to: EntityType): RelationType {
  if (to === "decision") return "decided_by";
  if (to === "ui-component" && (from === "feature" || from === "requirement")) return "designed_in";
  if (to === "component" && (from === "feature" || from === "component" || from === "requirement"))
    return "depends_on";
  if (from === "task" && (to === "feature" || to === "requirement")) return "tracks";
  if (from === "event") return "mentions";
  return "references";
}

function flattenWithParents(
  sections: Section[],
  parent: string | null,
  out: Map<string, string | null>,
) {
  for (const s of sections) {
    out.set(s.id, parent);
    flattenWithParents(s.children, s.id, out);
  }
  return out;
}

/** Build the project model: extract per doc, merge across docs, relate, roll up. */
/** A section heading found as a "feature" in this many specs is their template's structure. */
const RECURRING_SECTION = 4;
const SECTION_FEATURE = new Set(["section of a spec", "spec section with requirements"]);

/**
 * Docs written from one template share headings ("Not done yet", "Decisions taken while
 * building it"). Those sections are not features: drop them, and when that leaves a doc with
 * no feature, the doc itself is one feature named by its title.
 */
function foldRecurringSections(extractions: Map<string, DocExtraction>, docs: ExtractInputDoc[]) {
  const isSectionFeature = (c: Candidate) =>
    c.type === "feature" && !c.group && SECTION_FEATURE.has(c.evidence);
  const docsByName = new Map<string, Set<string>>();
  for (const x of extractions.values())
    for (const c of x.candidates.filter(isSectionFeature)) {
      const name = c.name.toLowerCase();
      docsByName.set(name, (docsByName.get(name) ?? new Set()).add(x.docPath));
    }
  const recurring = new Set(
    [...docsByName].filter(([, paths]) => paths.size >= RECURRING_SECTION).map(([n]) => n),
  );
  if (recurring.size === 0) return;

  for (const doc of docs) {
    const x = extractions.get(doc.path)!;
    const drop = new Set(
      x.candidates
        .filter((c) => isSectionFeature(c) && recurring.has(c.name.toLowerCase()))
        .map((c) => c.key),
    );
    if (drop.size === 0) continue;
    const kept = x.candidates.filter((c) => !drop.has(c.key));
    let home = kept.find((c) => c.type === "feature");
    if (!home) {
      const first = x.candidates.find((c) => drop.has(c.key))!;
      home = {
        ...first,
        key: `${doc.path}#doc`,
        name: titleSubject(doc.title) ?? cleanName(doc.title),
        aliases: [],
        sectionId: doc.sections[0]?.id ?? null,
        anchor: { path: doc.path, startLine: 1, endLine: Math.max(1, doc.lineCount) },
        confidence: 0.6,
        evidence: "spec doc about one feature",
        facts: x.candidates.filter((c) => drop.has(c.key)).flatMap((c) => c.facts),
        items: [],
        attrs: {},
        context: "",
      };
      kept.unshift(home);
      x.docEntity ??= home.key;
      // Requirements and UI of the dropped sections now belong to the doc's feature.
      for (const c of kept) if (c.parent && drop.has(c.parent)) c.parent = home.key;
      for (const e of x.edges) {
        if (drop.has(e.from)) e.from = home.key;
        if (drop.has(e.to)) e.to = home.key;
      }
    } else {
      for (const c of kept) if (c.parent && drop.has(c.parent)) c.parent = null;
      x.edges = x.edges.filter((e) => !drop.has(e.from) && !drop.has(e.to));
    }
    x.candidates = kept;
  }
}

/**
 * Build the project model. Docs a model has read (`readings`, by path) are understood from its
 * reading; the rest by rules.
 */
export function buildProjectModel(
  docs: ExtractInputDoc[],
  readings?: ReadonlyMap<string, DocReading>,
): ProjectModel {
  const extractions = new Map<string, DocExtraction>(
    docs.map((d) => {
      const rules = extractDoc(d);
      const reading = readings?.get(d.path);
      return [d.path, reading ? extractFromReading(d, reading, rules) : rules];
    }),
  );
  foldRecurringSections(extractions, docs);
  const candidates = [...extractions.values()].flatMap((x) => x.candidates);
  const byKey = new Map(candidates.map((c) => [c.key, c]));

  // 1. Merge candidates that name the same thing. Only candidates sharing a word are compared.
  const uf = new UnionFind();
  const nameTokens = new Map(candidates.map((c) => [c.key, namesOf(c).map(tokenSet)]));
  const byType = new Map<EntityType, Candidate[]>();
  for (const c of candidates) {
    const list = byType.get(c.type);
    if (list) list.push(c);
    else byType.set(c.type, [c]);
  }
  // Docs of one feature folder describe one feature, whatever each calls it.
  const firstOfGroup = new Map<string, string>();
  for (const c of candidates) {
    if (!c.group) continue;
    const first = firstOfGroup.get(c.group);
    if (first) uf.union(first, c.key);
    else firstOfGroup.set(c.group, c.key);
  }

  // A merged group may hold at most one feature folder: two folders are two features.
  const folderOf = new Map<string, string>();
  for (const c of candidates) if (c.group) folderOf.set(uf.find(c.key), c.group);
  const join = (a: string, b: string) => {
    const fa = folderOf.get(uf.find(a));
    const fb = folderOf.get(uf.find(b));
    if (fa && fb && fa !== fb) return;
    uf.union(a, b);
    const folder = fa ?? fb;
    if (folder) folderOf.set(uf.find(a), folder);
  };

  for (const [type, list] of byType) {
    if (!MERGEABLE.has(type)) continue;
    const index = tokenIndex(list, (c) => nameTokens.get(c.key)!);
    for (const a of list) {
      const aSets = nameTokens.get(a.key)!;
      for (const b of neighbours(index, aSets)) {
        if (b.key <= a.key || uf.find(a.key) === uf.find(b.key)) continue;
        if (a.docPath === b.docPath && a.ownsSection && b.ownsSection) continue;
        const bSets = nameTokens.get(b.key)!;
        if (aSets.some((x) => bSets.some((y) => setSimilarity(x, y) >= 0.8))) join(a.key, b.key);
      }
    }
  }

  const groups = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const root = uf.find(c.key);
    const g = groups.get(root);
    if (g) g.push(c);
    else groups.set(root, [c]);
  }

  // 2. One entity per group.
  const usedIds = new Set<string>();
  const entityOf = new Map<string, Entity>();
  const entities: Entity[] = [];
  for (const group of groups.values()) {
    // Prefer a section heading, then higher confidence; ties keep the earliest (document order).
    const better = (c: Candidate, best: Candidate) =>
      c.ownsSection !== best.ownsSection ? c.ownsSection : c.confidence > best.confidence;
    const rep = group.reduce((best, c) => (better(c, best) ? c : best));
    const base = `${rep.type}:${slug(rep.name).slice(0, 60).replace(/-$/, "")}`;
    let id = base;
    for (let i = 2; usedIds.has(id); i++) id = `${base}-${i}`;
    usedIds.add(id);

    const aliases = new Map<string, string>();
    for (const c of group)
      for (const n of namesOf(c))
        if (n.toLowerCase() !== rep.name.toLowerCase()) aliases.set(n.toLowerCase(), n);

    const entity: Entity = {
      id,
      type: rep.type,
      name: rep.name,
      aliases: [...aliases.values()],
      confidence: combine(group.map((c) => c.confidence)),
      sources: group.map((c) => ({
        anchor: c.anchor,
        sectionId: c.sectionId,
        evidence: c.evidence,
      })),
      status: rep.status,
      attrs: Object.assign({}, ...[...group].reverse().map((c) => c.attrs)) as Record<
        string,
        string
      >,
      facts: group.flatMap((c) => c.facts),
      items: group.flatMap((c) => c.items),
    };
    entities.push(entity);
    for (const c of group) entityOf.set(c.key, entity);
  }

  // 3. Relations.
  const relations = new Map<string, Relation>();
  const relate = (
    type: RelationType,
    from: Entity | undefined,
    to: Entity | undefined,
    confidence: number,
    source: EntitySource,
  ) => {
    if (!from || !to || from === to) return;
    const id = `${type}|${from.id}|${to.id}`;
    const existing = relations.get(id);
    if (existing) {
      existing.confidence = Math.max(existing.confidence, confidence);
      if (
        !existing.sources.some(
          (s) =>
            s.anchor.path === source.anchor.path && s.anchor.startLine === source.anchor.startLine,
        )
      )
        existing.sources.push(source);
      return;
    }
    relations.set(id, { id, type, source: from.id, target: to.id, confidence, sources: [source] });
  };

  // 3a. Nesting: requirement in a feature, task in a milestone.
  for (const c of candidates) {
    if (!c.parent || !c.parentRelation) continue;
    const parent = byKey.get(c.parent);
    relate(
      c.parentRelation,
      entityOf.get(c.key),
      parent && entityOf.get(parent.key),
      Math.min(c.confidence, 0.9),
      {
        anchor: c.anchor,
        sectionId: c.sectionId,
        evidence: `listed under "${parent?.name}"`,
      },
    );
  }

  // 3b. Diagram arrows.
  for (const x of extractions.values())
    for (const e of x.edges)
      relate(e.type, entityOf.get(e.from), entityOf.get(e.to), e.confidence, {
        anchor: e.anchor,
        sectionId: null,
        evidence: e.evidence,
      });

  // 3b'. Relations a model named to something another doc defines.
  const nameEdges = [...extractions.values()].flatMap((x) => x.nameEdges ?? []);
  if (nameEdges.length) {
    const named = entities.map((e) => ({ e, names: [e.name, ...e.aliases].map(tokenSet) }));
    const index = tokenIndex(named, (n) => n.names);
    for (const edge of nameEdges) {
      const from = entityOf.get(edge.from);
      const want = tokenSet(edge.toName);
      const target = [...neighbours(index, [want])]
        .filter(
          (n) =>
            n.e !== from &&
            edge.toTypes.includes(n.e.type) &&
            n.names.some((x) => setSimilarity(x, want) >= 0.8),
        )
        .sort((a, b) => b.e.confidence - a.e.confidence)[0]?.e;
      if (!target) continue;
      const source = { anchor: edge.anchor, sectionId: null, evidence: edge.evidence };
      if (edge.reverse) relate(edge.type, target, from, edge.confidence, source);
      else relate(edge.type, from, target, edge.confidence, source);
    }
  }

  // 3c. Links between sections that define entities.
  const docByPath = new Map(docs.map((d) => [d.path, d]));
  const sectionParents = new Map(
    docs.map((d) => [d.path, flattenWithParents(d.sections, null, new Map())]),
  );

  const ownerOfSection = (docPath: string, sectionId: string | null): Candidate | null => {
    const x = extractions.get(docPath)!;
    const parents = sectionParents.get(docPath)!;
    for (let s = sectionId; s; s = parents.get(s) ?? null) {
      const owner = x.candidates.find((c) => c.ownsSection && c.sectionId === s);
      if (owner) return owner;
    }
    return x.docEntity ? byKey.get(x.docEntity)! : null;
  };

  const ownerOfLink = (docPath: string, link: DocLink): Candidate | null => {
    const line = link.anchor.startLine;
    const item = extractions
      .get(docPath)!
      .candidates.filter(
        (c) =>
          !c.ownsSection &&
          c.anchor.startLine <= line &&
          line <= c.anchor.endLine &&
          c.type !== "component",
      )
      .sort(
        (a, b) => a.anchor.endLine - a.anchor.startLine - (b.anchor.endLine - b.anchor.startLine),
      )[0];
    return item ?? ownerOfSection(docPath, link.sectionId);
  };

  const targetOfLink = (link: DocLink): Candidate | null => {
    if (link.kind !== "internal" || link.targetPath === null) return null;
    let path = link.targetPath;
    if (!docByPath.has(path)) {
      const prefix = path === "." ? "" : `${path}/`;
      const index = INDEX_FILES.map((f) => prefix + f).find((p) => docByPath.has(p));
      if (!index) return null;
      path = index;
    }
    if (link.fragment) {
      const parents = sectionParents.get(path)!;
      if (parents.has(link.fragment)) return ownerOfSection(path, link.fragment);
    }
    const x = extractions.get(path)!;
    return x.docEntity ? byKey.get(x.docEntity)! : null;
  };

  for (const doc of docs) {
    for (const link of doc.links) {
      const from = ownerOfLink(doc.path, link);
      const to = from && targetOfLink(link);
      if (!from || !to) continue;
      relate(
        relationTypeFor(from.type, to.type),
        entityOf.get(from.key),
        entityOf.get(to.key),
        0.85,
        {
          anchor: link.anchor,
          sectionId: link.sectionId,
          evidence: `link "${link.text || link.url}"`,
        },
      );
    }
  }

  // 3d. Mentions by name.
  const named = (type: EntityType) =>
    entities
      .filter((e) => e.type === type)
      .map((e) => ({ entity: e, names: [e.name, ...e.aliases].map((n) => tokenSet(n)) }));
  const features = named("feature");
  const components = [...named("component"), ...named("ui-component")];
  const requirements = entities
    .filter((e) => e.type === "requirement")
    .map((e) => ({ entity: e, tokens: tokenSet(e.name) }));

  const overlap = (a: Set<string>, b: Set<string>) => {
    let n = 0;
    for (const t of a) if (b.has(t)) n++;
    return n;
  };
  /** A short phrase that is fully contained in a requirement, or a strong overlap. */
  const matchesRequirement = (text: Set<string>, req: Set<string>, strict: boolean) => {
    const shared = overlap(text, req);
    if (shared < 2) return false;
    // A long paragraph shares words with almost anything: it must contain the whole requirement.
    if (text.size > 2 * req.size) return shared === req.size && shared >= 3;
    if (shared === text.size || shared === req.size) return true;
    return !strict && shared >= 0.5 * Math.min(text.size, req.size);
  };
  const reqIndex = tokenIndex(requirements, (r) => [r.tokens]);
  const featureIndex = tokenIndex([...features, ...components], (f) => f.names);
  const candidateOf = new Map<Entity, Candidate>();
  for (const c of candidates)
    if (!candidateOf.has(entityOf.get(c.key)!)) candidateOf.set(entityOf.get(c.key)!, c);
  const inSpec = new Set(
    [...relations.values()].filter((r) => r.type === "part_of").map((r) => r.source),
  );

  for (const task of entities.filter((e) => e.type === "task")) {
    // Only roadmap and plan tasks are matched by name. Tasks that already know their feature
    // (a feature folder's tasks file) and loose checklists elsewhere are not guessed at.
    if (inSpec.has(task.id) || candidateOf.get(task)!.parentRelation !== "scheduled_in") continue;
    const text = tokenSet(`${task.name} ${candidateOf.get(task)!.context}`);
    const own = tokenSet(task.name);
    const source: EntitySource = {
      anchor: task.sources[0]!.anchor,
      sectionId: task.sources[0]!.sectionId,
      evidence: "",
    };
    for (const f of neighbours(featureIndex, [text]))
      if (f.entity.type === "feature" && f.names.some((n) => mentions(text, n)))
        relate("tracks", task, f.entity, 0.6, {
          ...source,
          evidence: `mentions "${f.entity.name}"`,
        });
    for (const r of neighbours(reqIndex, [own]))
      if (matchesRequirement(own, r.tokens, true))
        relate("tracks", task, r.entity, 0.65, {
          ...source,
          evidence: `matches requirement "${r.entity.name}"`,
        });
  }

  for (const event of entities.filter((e) => e.type === "event")) {
    for (const item of event.items) {
      const text = tokenSet(item.text);
      const source = (name: string): EntitySource => ({
        anchor: item.anchor,
        sectionId: event.sources[0]!.sectionId,
        evidence: `mentions "${name}"`,
      });
      for (const f of neighbours(featureIndex, [text]))
        if (f.names.some((n) => mentions(text, n)))
          relate("mentions", event, f.entity, 0.6, source(f.entity.name));
      for (const r of neighbours(reqIndex, [text]))
        if (matchesRequirement(text, r.tokens, false))
          relate("mentions", event, r.entity, 0.55, source(r.entity.name));
    }
  }

  // Features whose text names a component depend on it.
  const componentIndex = tokenIndex(components, (c) => c.names);
  for (const f of entities.filter((e) => e.type === "feature")) {
    for (const src of f.sources) {
      const doc = docByPath.get(src.anchor.path)!;
      const inSection = (line: number) =>
        line >= src.anchor.startLine && line <= src.anchor.endLine;
      const texts = [
        ...doc.paragraphs.filter((p) => inSection(p.anchor.startLine)),
        ...doc.listItems.filter((i) => inSection(i.anchor.startLine)),
      ];
      for (const t of texts) {
        const tokens = tokenSet(t.text);
        for (const c of neighbours(componentIndex, [tokens]))
          if (c.names.some((n) => mentions(tokens, n)))
            relate(
              c.entity.type === "ui-component" ? "designed_in" : "depends_on",
              f,
              c.entity,
              0.5,
              {
                anchor: t.anchor,
                sectionId: t.sectionId,
                evidence: `mentions "${c.entity.name}"`,
              },
            );
      }
    }
  }

  // Components whose own section names a feature or another component: the feature (or the
  // other component's user) relies on it. "API server: handles auth" → Authentication uses it.
  for (const comp of entities.filter((e) => e.type === "component")) {
    for (const src of comp.sources) {
      if (!src.sectionId) continue;
      const doc = docByPath.get(src.anchor.path)!;
      const texts = [
        ...doc.paragraphs.filter((p) => p.sectionId === src.sectionId),
        ...doc.listItems.filter((i) => i.sectionId === src.sectionId),
      ];
      for (const t of texts) {
        const tokens = tokenSet(t.text);
        for (const f of neighbours(featureIndex, [tokens])) {
          if (f.entity === comp || f.entity.type === "ui-component") continue;
          if (!f.names.some((n) => mentions(tokens, n))) continue;
          const source: EntitySource = {
            anchor: t.anchor,
            sectionId: t.sectionId,
            evidence: `${comp.name} section mentions "${f.entity.name}"`,
          };
          if (f.entity.type === "feature") relate("depends_on", f.entity, comp, 0.5, source);
          else relate("depends_on", comp, f.entity, 0.5, source);
        }
      }
    }
  }

  // 4. Roll up status and progress.
  const all = [...relations.values()];
  const byId = new Map(entities.map((e) => [e.id, e]));
  const touching = new Map<string, Relation[]>();
  for (const r of all)
    for (const id of [r.source, r.target]) {
      const list = touching.get(id);
      if (list) list.push(r);
      else touching.set(id, [r]);
    }
  const incoming = (e: Entity, type: RelationType) =>
    (touching.get(e.id) ?? [])
      .filter((r) => r.target === e.id && r.type === type)
      .map((r) => byId.get(r.source)!);
  const tally = (items: Entity[]) => ({
    done: items.filter((i) => i.status === "done").length,
    total: items.length,
  });

  for (const m of entities.filter((e) => e.type === "milestone")) {
    const t = tally(incoming(m, "scheduled_in"));
    if (t.total) {
      m.progress = t;
      m.status = t.done === t.total ? "done" : t.done > 0 ? "in-progress" : "planned";
    }
  }

  // Other docs pointing at a feature corroborate it.
  for (const f of entities.filter((e) => e.type === "feature")) {
    const ownDocs = new Set(f.sources.map((src) => src.anchor.path));
    const corroborated = (touching.get(f.id) ?? []).some(
      (r) => r.type !== "part_of" && r.sources.some((src) => !ownDocs.has(src.anchor.path)),
    );
    if (corroborated && f.confidence < 0.8) f.confidence = combine([f.confidence, 0.3]);
  }

  for (const f of entities.filter((e) => e.type === "feature")) {
    const reqs = incoming(f, "part_of");
    const tasks = [
      ...new Set([...incoming(f, "tracks"), ...reqs.flatMap((r) => incoming(r, "tracks"))]),
    ];
    // Requirements count towards progress only when the docs tick them off.
    const r = tally(reqs.filter((x) => x.status !== "unknown"));
    const t = tally(tasks);
    if (r.total) {
      f.progress = { ...r, of: "requirements" };
      f.status = r.done === r.total ? "done" : r.done > 0 || t.done > 0 ? "in-progress" : "open";
    } else if (t.total) {
      f.progress = { ...t, of: "tasks" };
      f.status = t.done === t.total ? "done" : t.done > 0 ? "in-progress" : "planned";
    }
  }

  entities.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
  const tokens = [...extractions.values()].flatMap((x) => x.tokens);
  return { entities, relations: all, tokens };
}
