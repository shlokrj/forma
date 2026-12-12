import type { DocKind } from "../classify/classify.js";
import type { DocListItem, ParsedDoc, Section, SourceAnchor } from "../parse/types.js";
import { parseMermaidFlowchart } from "./mermaid.js";
import { featureFolder, isTemplate, titleSubject } from "./folders.js";
import { cleanName } from "./normalize.js";
import type { DocTable } from "../parse/types.js";
import type {
  DesignToken,
  EntityType,
  EventItem,
  Fact,
  RelationType,
  WorkStatus,
} from "./types.js";

export interface ExtractInputDoc extends ParsedDoc {
  classification: { kind: DocKind };
}

/** An entity as one doc describes it, before merging across docs. */
export interface Candidate {
  key: string;
  type: EntityType;
  name: string;
  aliases: string[];
  docPath: string;
  sectionId: string | null;
  anchor: SourceAnchor;
  /** Candidate this one belongs to (requirement → feature, task → milestone). */
  parent: string | null;
  parentRelation: RelationType | null;
  status: WorkStatus;
  attrs: Record<string, string>;
  facts: Fact[];
  items: EventItem[];
  confidence: number;
  evidence: string;
  /** True when links written in this section belong to this entity. */
  ownsSection: boolean;
  /** Extra text used for mention matching (for example the section a task sits in). */
  context: string;
  /** Candidates with the same group are one entity (every doc of a feature folder). */
  group?: string;
}

export interface CandidateEdge {
  from: string;
  to: string;
  type: RelationType;
  anchor: SourceAnchor;
  evidence: string;
  confidence: number;
}

/**
 * A relation to something named in the docs but not defined in this doc ("uses Postgres"):
 * resolved by name once every doc is merged, and dropped if nothing has that name.
 */
export interface NameEdge {
  from: string;
  toName: string;
  /** Types the named thing may have. */
  toTypes: EntityType[];
  type: RelationType;
  /** The relation points from the named thing to `from` (a feature designed in this UI). */
  reverse?: boolean;
  anchor: SourceAnchor;
  evidence: string;
  confidence: number;
}

export interface DocExtraction {
  docPath: string;
  candidates: Candidate[];
  edges: CandidateEdge[];
  nameEdges?: NameEdge[];
  /** Candidate that stands for the whole doc (an ADR, a one-feature spec). */
  docEntity: string | null;
  tokens: DesignToken[];
}

/** The line of one table row, when the table is laid out one row per line as usual. */
export function rowAnchor(t: DocTable, i: number): SourceAnchor {
  const lines = t.anchor.endLine - t.anchor.startLine + 1;
  if (lines !== t.rows.length + 2) return t.anchor;
  const line = t.anchor.startLine + 2 + i;
  return { ...t.anchor, startLine: line, endLine: line };
}

const TOKEN_NAME = /^(--|\$)?[a-z][\w-]*([./-][\w-]+)+$/i;

/** Tables of design tokens: a token/name column and a value column, or token-like keys. */
export function tokensIn(tables: DocTable[]): DesignToken[] {
  const tokens: DesignToken[] = [];
  for (const t of tables) {
    if (t.header.length < 2) continue;
    const valueCol = t.header.findIndex((h) => /value|hex|color|size/i.test(h));
    const named = /token|name|variable|var/i.test(t.header[0]!);
    const tokenLike = t.rows.length > 0 && t.rows.every((r) => TOKEN_NAME.test(r[0] ?? ""));
    if (!(named && valueCol > 0) && !tokenLike) continue;
    const col = valueCol > 0 ? valueCol : 1;
    t.rows.forEach((r, i) => {
      const name = r[0]?.replace(/`/g, "").trim();
      const value = r[col]?.replace(/`/g, "").trim();
      if (name && value) tokens.push({ name, value, anchor: rowAnchor(t, i) });
    });
  }
  return tokens;
}

const GENERIC_HEADINGS = new Set(
  [
    "overview",
    "introduction",
    "intro",
    "summary",
    "tl;dr",
    "tldr",
    "background",
    "context",
    "motivation",
    "goals",
    "non-goals",
    "goals and non-goals",
    "scope",
    "in scope",
    "out of scope",
    "requirements",
    "functional requirements",
    "non-functional requirements",
    "acceptance criteria",
    "user stories",
    "user scenarios",
    "user scenarios & testing",
    "user scenarios and testing",
    "acceptance scenarios",
    "edge cases",
    "success criteria",
    "measurable outcomes",
    "key entities",
    "clarifications",
    "technical context",
    "constitution check",
    "project structure",
    "complexity tracking",
    "review & acceptance checklist",
    "execution flow",
    "research",
    "data model",
    "quickstart",
    "contracts",
    "shared contracts",
    "interfaces",
    "workflow",
    "workflows",
    "team workflow",
    "data flow",
    "conventions",
    "open issues",
    "test scope",
    "test plan",
    "what it is",
    "what it does",
    "fields",
    "properties",
    "attributes",
    "relationships",
    "rules",
    "business rules",
    "validation",
    "validation rules",
    "behaviour",
    "behavior",
    "states",
    "lifecycle",
    "glossary",
    "terminology",
    "definitions",
    "references",
    "appendix",
    "faq",
    "open questions",
    "questions",
    "notes",
    "status",
    "table of contents",
    "contents",
    "toc",
    "getting started",
    "development",
    "installation",
    "install",
    "usage",
    "setup",
    "contributing",
    "license",
    "changelog",
    "examples",
    "example",
    "links",
    "resources",
    "see also",
    "risks",
    "assumptions",
    "constraints",
    "dependencies",
    "timeline",
    "milestones",
    "success metrics",
    "metrics",
    "problem",
    "the problem",
    "problem statement",
    "solution",
    "proposal",
    "alternatives",
    "alternatives considered",
    "decision",
    "consequences",
    "testing",
    "rollout",
    "security",
    "privacy",
    "conclusion",
    "next steps",
    "out of scope / non-goals",
    "who it is for",
    "audience",
    "personas",
    "users",
    "principles",
    "core principles",
  ].map((h) => h.toLowerCase()),
);

export const REQUIREMENT_HEADING =
  /^(functional |non-functional )?(requirements?|acceptance criteria|user stories|must[- ]haves?|capabilities|behaviou?rs?|rules)\b/i;
const MILESTONE_HEADING =
  /^(v\d+(\.\d+)*\b|phase\s*\d+|milestone|stage\s*\d+|sprint\s*\d+|q[1-4]\b|h[12]\b|now\b|next\b(?!\s+steps?\b)|later\b|mvp\b|alpha\b|beta\b|ga\b|launch\b|\d{4}-\d{2}(-\d{2})?\b)/i;
const ARCH_CONTAINER =
  /^(components?|services?|modules?|building blocks|containers|subsystems|system components|packages|layers)\b/i;
const UI_CONTAINER = /^(components?|patterns|elements|widgets|ui components)\b/i;
/** A spec section that describes a piece of UI: "Sign-in screen", "Checkout page". */
const UI_SECTION =
  /\b(screen|page|form|dialog|modal|view|panel|sheet|card|menu|sidebar|header|footer|toolbar|banner|widget|wireframe|mockup|layout|ui)$/i;
const DATE = /\b(\d{4}-\d{2}-\d{2})\b/;
const VERSION_HEADING = /^\[?v?(\d+\.\d+(\.\d+)?(-[\w.]+)?)\]?/i;
const DECISION_ENTRY = /^(\d{3,4})[:.\s-]+\s*(.+)$/;

/** Heading text without numbering or a parenthetical, lowercased, for rule matching. */
export const plain = (heading: string) =>
  cleanName(heading)
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .trim()
    .toLowerCase();

/** Headings of a pitch or vision doc: they say why and for whom, not what the product does. */
const PITCH_HEADING =
  /^(the )?(problem|problem statement|one[- ]liner|elevator pitch|pitch|vision|mission|why|why now|why this|audience|target (users|audience|experience)|who (it is|it's|this is|is it) for|(core |guiding |design )?principles|values|positioning|differentiators|what makes (it|us|this) different|what (we are|we're) building|what it is|north star|the experience|non-goals)$/;

/** A heading over the features, each with a heading of its own under it: "Features", "Key features". */
const FEATURE_CONTAINER =
  /^(the )?((core|key|main|major|product|user|planned|mvp) )?(features?( list)?|functionality|capabilities)$/;

const isGeneric = (heading: string) =>
  GENERIC_HEADINGS.has(plain(heading)) || PITCH_HEADING.test(plain(heading));

/** Docs about the project as a whole, which are not one feature even with no feature sections. */
const WHOLE_PROJECT_TITLE =
  /^(vision|mission|overview|about|introduction|readme|product vision|project vision)$/i;

export function flatten(sections: Section[]): Section[] {
  return sections.flatMap((s) => [s, ...flatten(s.children)]);
}

const within = (a: SourceAnchor, s: Section) =>
  a.startLine >= s.anchor.startLine && a.startLine <= s.anchor.endLine;

const statusOf = (checked: boolean | null): WorkStatus =>
  checked === true ? "done" : checked === false ? "open" : "unknown";

const shorten = (text: string, max = 140) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** A doc's own date: front matter (`date`, `published_at`, `created`), else its file name. */
function docDate(doc: ParsedDoc): string | undefined {
  const fm = doc.frontmatter ?? {};
  for (const key of ["date", "published_at", "published", "created", "created_at"]) {
    const v = fm[key];
    if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
    if (typeof v === "string") {
      const m = v.match(DATE);
      if (m) return m[1];
    }
  }
  return doc.path
    .split("/")
    .pop()!
    .match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
}

/** "Key: value" or "**Key:** value" list items. */
function keyValue(text: string): [string, string] | null {
  const m = text.match(/^\**([A-Za-z][\w /&-]{0,40}?)\**\s*:\**\s+(.+)$/);
  return m ? [m[1]!.trim(), m[2]!.trim()] : null;
}

/** Sections that hold the doc's real content: the h1's children if there is one h1 on top. */
function contentSections(doc: ParsedDoc): Section[] {
  const roots = doc.sections;
  if (roots.length === 1 && roots[0]!.depth === 1) return roots[0]!.children;
  return roots;
}

export function extractDoc(doc: ExtractInputDoc): DocExtraction {
  const out: DocExtraction = {
    docPath: doc.path,
    candidates: [],
    edges: [],
    docEntity: null,
    tokens: doc.classification.kind === "design-system" ? tokensIn(doc.tables) : [],
  };
  const all = flatten(doc.sections);
  const consumedItems = new Set<DocListItem>();
  let n = 0;

  const add = (
    c: Omit<Candidate, "key" | "docPath" | "aliases" | "facts" | "items" | "attrs" | "context"> &
      Partial<Pick<Candidate, "aliases" | "facts" | "items" | "attrs" | "context">>,
  ): Candidate => {
    const cand: Candidate = {
      key: `${doc.path}#${n++}`,
      docPath: doc.path,
      aliases: [],
      facts: [],
      items: [],
      attrs: {},
      context: "",
      ...c,
    };
    out.candidates.push(cand);
    return cand;
  };

  const itemsIn = (s: Section) => doc.listItems.filter((i) => within(i.anchor, s));
  const directItemsIn = (s: Section) => doc.listItems.filter((i) => i.sectionId === s.id);

  const factsIn = (s: Section): Fact[] =>
    doc.tables
      .filter((t) => within(t.anchor, s) && t.header.length >= 2)
      .flatMap((t) =>
        t.rows.flatMap((r, i) =>
          r[0] ? [{ key: r[0], value: r.slice(1).join(" | "), anchor: rowAnchor(t, i) }] : [],
        ),
      );

  /** Every table row of the doc as a fact. */
  const allFacts = (): Fact[] =>
    doc.tables.flatMap((t) =>
      t.header.length >= 2
        ? t.rows.map((r, i) => ({
            key: r[0] ?? "",
            value: r.slice(1).join(" | "),
            anchor: rowAnchor(t, i),
          }))
        : [],
    );

  /** The first paragraph of a section, as `attrs.description`. */
  const description = (s: Section): Record<string, string> => {
    const p = doc.paragraphs.find((p) => p.sectionId === s.id);
    return p ? { description: p.text } : {};
  };

  const kind = doc.classification.kind;
  // Templates describe no project: nothing to extract.
  if (isTemplate(doc.path)) return out;
  const folder = featureFolder(doc.path);

  // ---- Features and requirements (specs) ----
  const extractRequirements = (scope: Section | null, feature: Candidate) => {
    const items = scope ? itemsIn(scope) : doc.listItems;
    let count = 0;
    for (const item of items) {
      if (consumedItems.has(item) || !item.text) continue;
      const heading = all.find((s) => s.id === item.sectionId)?.heading ?? "";
      const isReq =
        item.checked !== null ||
        (item.depth === 1 && REQUIREMENT_HEADING.test(plain(heading))) ||
        /\b(shall|must)\b/i.test(item.text);
      if (!isReq) continue;
      consumedItems.add(item);
      count++;
      add({
        type: "requirement",
        name: shorten(item.text),
        sectionId: item.sectionId,
        anchor: item.anchor,
        parent: feature.key,
        parentRelation: "part_of",
        status: statusOf(item.checked),
        confidence: 0.8,
        evidence:
          item.checked !== null ? "checkbox in a feature section" : `item under "${heading}"`,
        ownsSection: false,
      });
    }
    return count;
  };

  /** Sections of a feature that describe its UI become UI components the feature is designed in. */
  const extractUiSections = (sections: Section[], feature: Candidate) => {
    for (const s of sections) {
      // Short names only: "Sign-in screen" is UI, "User Story 2 - See groups on their page" is not.
      const heading = plain(s.heading);
      if (!UI_SECTION.test(heading) || isGeneric(s.heading)) continue;
      if (heading.split(/\s+/).length > 4 || /\b(stor(y|ies)|scenario)\b/.test(heading)) continue;
      const items = directItemsIn(s);
      if (items.length === 0) continue;
      const ui = add({
        type: "ui-component",
        name: cleanName(s.heading),
        sectionId: s.id,
        anchor: s.anchor,
        parent: null,
        parentRelation: null,
        status: "unknown",
        confidence: 0.7,
        evidence: "UI section of a spec",
        ownsSection: true,
        items: items.map((i) => ({ text: i.text, anchor: i.anchor })),
        attrs: description(s),
      });
      out.edges.push({
        from: feature.key,
        to: ui.key,
        type: "designed_in",
        anchor: s.anchor,
        evidence: `"${ui.name}" section of the ${feature.name} spec`,
        confidence: 0.8,
      });
    }
  };

  // ---- Feature folders (spec-kit, kiro): every doc in the folder is about one feature ----
  if (folder) {
    const subject = titleSubject(doc.title);
    const name = folder.role === "spec" ? (subject ?? folder.name) : folder.name;
    const feature = add({
      type: "feature",
      name,
      aliases: [...new Set([folder.name, subject ?? ""])].filter((a) => a && a !== name),
      sectionId: doc.sections[0]?.id ?? null,
      anchor: { path: doc.path, startLine: 1, endLine: Math.max(1, doc.lineCount) },
      parent: null,
      parentRelation: null,
      status: "unknown",
      confidence: folder.role === "spec" ? 0.9 : 0.5,
      evidence:
        folder.role === "spec"
          ? `spec of the ${folder.dir} feature folder`
          : `${folder.role === "other" ? "doc" : folder.role} in the ${folder.dir} feature folder`,
      ownsSection: folder.role === "spec",
      group: folder.dir,
    });
    if (folder.role === "spec") {
      feature.facts = allFacts();
      extractRequirements(null, feature);
      extractUiSections(all, feature);
      out.docEntity = feature.key;
    } else if (folder.role === "tasks" || folder.role === "plan") {
      for (const item of doc.listItems) {
        if (item.checked === null || !item.text) continue;
        consumedItems.add(item);
        const heading = all.find((s) => s.id === item.sectionId)?.heading ?? "";
        add({
          type: "task",
          name: shorten(item.text),
          sectionId: item.sectionId,
          anchor: item.anchor,
          parent: feature.key,
          parentRelation: "tracks",
          status: statusOf(item.checked),
          confidence: 0.8,
          evidence: `checkbox in the ${folder.dir} ${folder.role} file`,
          ownsSection: false,
          attrs: heading && heading !== doc.title ? { phase: cleanName(heading) } : {},
          context: heading,
        });
      }
    }
  }

  if (!folder && kind === "spec") {
    const featureSections = contentSections(doc)
      .flatMap((s) =>
        FEATURE_CONTAINER.test(plain(s.heading)) && s.children.length ? s.children : [s],
      )
      .filter((s) => !isGeneric(s.heading));
    if (featureSections.length === 0 && WHOLE_PROJECT_TITLE.test(cleanName(doc.title))) {
      // A vision doc: what the project is for. Its sections are not features.
    } else if (featureSections.length === 0) {
      const feature = add({
        type: "feature",
        name: titleSubject(doc.title) ?? cleanName(doc.title),
        sectionId: doc.sections[0]?.id ?? null,
        anchor: { path: doc.path, startLine: 1, endLine: Math.max(1, doc.lineCount) },
        parent: null,
        parentRelation: null,
        status: "unknown",
        confidence: 0.6,
        evidence: "spec doc about one feature",
        ownsSection: true,
      });
      feature.facts = allFacts();
      extractRequirements(null, feature);
      extractUiSections(all, feature);
      out.docEntity = feature.key;
    } else {
      for (const s of featureSections) {
        const feature = add({
          type: "feature",
          name: cleanName(s.heading),
          sectionId: s.id,
          anchor: s.anchor,
          parent: null,
          parentRelation: null,
          status: "unknown",
          confidence: 0.5,
          evidence: "section of a spec",
          ownsSection: true,
          facts: factsIn(s),
        });
        if (extractRequirements(s, feature) > 0) {
          feature.confidence = 0.8;
          feature.evidence = "spec section with requirements";
        }
        extractUiSections(flatten(s.children), feature);
      }
    }
  }

  // ---- Components (architecture docs) ----
  if (kind === "architecture") {
    const containers = all.filter((s) => s.depth >= 2 && ARCH_CONTAINER.test(plain(s.heading)));
    const top = doc.sections.length === 1 ? doc.sections[0] : undefined;
    const componentSections =
      containers.length > 0
        ? containers.flatMap((c) =>
            c.children.filter((x) => !ARCH_CONTAINER.test(plain(x.heading))),
          )
        : top && /architecture|design|system/i.test(top.heading)
          ? top.children.filter((x) => !isGeneric(x.heading))
          : [];
    for (const s of componentSections) {
      add({
        type: "component",
        name: cleanName(s.heading).replace(/\s*\([^)]*\)\s*$/, ""),
        sectionId: s.id,
        anchor: s.anchor,
        parent: null,
        parentRelation: null,
        status: "unknown",
        confidence: containers.length ? 0.85 : 0.55,
        evidence: containers.length
          ? "section under a components heading"
          : "section of an architecture doc",
        ownsSection: true,
        facts: factsIn(s),
        items: directItemsIn(s).map((i) => ({ text: i.text, anchor: i.anchor })),
      });
    }

    // Boxes and arrows in flowcharts.
    for (const block of doc.codeBlocks) {
      if (block.lang !== "mermaid") continue;
      const chart = parseMermaidFlowchart(block.value);
      if (!chart) continue;
      const byId = new Map<string, Candidate>();
      for (const node of chart.nodes) {
        byId.set(
          node.id,
          add({
            type: "component",
            name: node.label,
            aliases: node.id !== node.label && node.id.length >= 2 ? [node.id] : [],
            sectionId: block.sectionId,
            anchor: block.anchor,
            parent: null,
            parentRelation: null,
            status: "unknown",
            confidence: 0.75,
            evidence: "box in a mermaid diagram",
            ownsSection: false,
          }),
        );
      }
      for (const e of chart.edges) {
        const from = byId.get(e.from);
        const to = byId.get(e.to);
        if (!from || !to || from === to) continue;
        out.edges.push({
          from: from.key,
          to: to.key,
          type: e.directed ? "depends_on" : "references",
          anchor: block.anchor,
          evidence: e.label ? `diagram arrow "${e.label}"` : "diagram arrow",
          confidence: 0.85,
        });
      }
    }
  }

  // ---- UI components (design systems) ----
  if (kind === "design-system") {
    const containers = all.filter((s) => UI_CONTAINER.test(plain(s.heading)));
    for (const s of containers.flatMap((c) => c.children)) {
      add({
        type: "ui-component",
        name: cleanName(s.heading),
        sectionId: s.id,
        anchor: s.anchor,
        parent: null,
        parentRelation: null,
        status: "unknown",
        confidence: 0.85,
        evidence: "section under a components heading in a design system",
        ownsSection: true,
        facts: factsIn(s),
        items: itemsIn(s).map((i) => ({ text: i.text, anchor: i.anchor })),
        attrs: description(s),
      });
    }
  }

  // ---- Milestones and tasks (roadmaps and plans) ----
  if (!folder && (kind === "roadmap" || kind === "plan")) {
    const candidates = all.filter((s) => s.depth > 1 || doc.sections.length > 1);
    let order = 0;
    for (const s of candidates) {
      const direct = directItemsIn(s);
      const looksLikeMilestone = MILESTONE_HEADING.test(plain(s.heading));
      const hasTasks = direct.some((i) => i.checked !== null);
      if (!looksLikeMilestone && !(kind === "roadmap" && hasTasks && !isGeneric(s.heading)))
        continue;
      // In a plan, "Stage 3: video localization" with only prose under it is a section about
      // stage 3, not a milestone: a plan's milestones list their work.
      if (kind === "plan" && !direct.some((i) => i.text)) continue;
      const attrs: Record<string, string> = { order: String(order++) };
      const date = s.heading.match(DATE)?.[1];
      if (date) attrs.date = date;
      for (const p of doc.paragraphs.filter((p) => p.sectionId === s.id)) {
        const kv = keyValue(p.text);
        if (kv && /^(exit|goal|due|target|date|deadline)/i.test(kv[0]))
          attrs[kv[0].toLowerCase()] = kv[1];
      }
      const milestone = add({
        type: "milestone",
        name: cleanName(s.heading),
        sectionId: s.id,
        anchor: s.anchor,
        parent: null,
        parentRelation: null,
        status: "unknown",
        confidence: looksLikeMilestone ? 0.85 : 0.7,
        evidence: looksLikeMilestone ? "milestone heading" : "roadmap section with tasks",
        ownsSection: true,
        attrs,
      });
      for (const item of direct) {
        if (!item.text || item.depth !== 1) continue;
        consumedItems.add(item);
        add({
          type: "task",
          name: shorten(item.text),
          sectionId: item.sectionId,
          anchor: item.anchor,
          parent: milestone.key,
          parentRelation: "scheduled_in",
          status: statusOf(item.checked),
          confidence: item.checked !== null ? 0.85 : 0.6,
          evidence: item.checked !== null ? "checkbox in a milestone" : "item in a milestone",
          ownsSection: false,
        });
      }
    }
  }

  // ---- Progress entries (progress logs and changelogs) ----
  if (kind === "progress" || kind === "changelog") {
    for (const s of all) {
      const date = s.heading.match(DATE)?.[1];
      const version = kind === "changelog" ? s.heading.match(VERSION_HEADING)?.[1] : undefined;
      if (!date && !version) continue;
      const items = itemsIn(s).filter((i) => i.depth === 1 && i.text);
      const paragraphs = items.length ? [] : doc.paragraphs.filter((p) => within(p.anchor, s));
      add({
        type: "event",
        name: cleanName(s.heading),
        sectionId: s.id,
        anchor: s.anchor,
        parent: null,
        parentRelation: null,
        status: "done",
        confidence: 0.9,
        evidence: date ? "dated entry" : "version entry",
        ownsSection: true,
        attrs: { ...(date ? { date } : {}), ...(version ? { version } : {}) },
        items: [...items, ...paragraphs].map((i) => ({ text: i.text, anchor: i.anchor })),
      });
    }
    // One entry per file ("changelog/2026-11-18-status-form.md"): the whole doc is the entry.
    const date = docDate(doc);
    if (!out.candidates.some((c) => c.type === "event") && date) {
      const items = doc.listItems.filter((i) => i.depth === 1 && i.text);
      const texts = items.length ? items : doc.paragraphs;
      add({
        type: "event",
        name: cleanName(doc.title),
        sectionId: doc.sections[0]?.id ?? null,
        anchor: { path: doc.path, startLine: 1, endLine: Math.max(1, doc.lineCount) },
        parent: null,
        parentRelation: null,
        status: "done",
        confidence: 0.85,
        evidence: "dated entry file",
        ownsSection: true,
        attrs: { date },
        items: texts.map((i) => ({ text: i.text, anchor: i.anchor })),
      });
    }
  }

  // ---- Decisions (ADRs and decision logs) ----
  // In a feature folder, a research doc's "Decision" sections are part of the feature.
  if (!folder && kind === "adr") {
    const entries = all.filter((s) => DECISION_ENTRY.test(cleanName(s.heading)));
    const readAttrs = (scope: Section | null) => {
      const attrs: Record<string, string> = {};
      const items = scope ? itemsIn(scope) : doc.listItems;
      for (const i of items) {
        const kv = keyValue(i.text);
        if (kv && /^(status|date|deciders?|owner)$/i.test(kv[0]))
          attrs[kv[0].toLowerCase()] = kv[1];
      }
      if (!attrs.status && !scope) {
        const statusSection = all.find((s) => plain(s.heading) === "status");
        const p = statusSection && doc.paragraphs.find((p) => p.sectionId === statusSection.id);
        if (p) attrs.status = p.text.split(/[\s.]/)[0]!.toLowerCase();
        const fm = doc.frontmatter;
        if (!attrs.status && typeof fm?.status === "string") attrs.status = fm.status;
        if (!attrs.date && fm?.date) attrs.date = String(fm.date);
      }
      if (attrs.status) attrs.status = attrs.status.toLowerCase();
      return attrs;
    };

    // A new project's log has one entry at first; the doc's title tells it from a single ADR.
    const isLog =
      entries.length >= 2 ||
      (entries.length === 1 &&
        entries[0]!.heading !== doc.title &&
        /^((architecture|design) )?(decisions?( (log|records?))?|adrs?)$/.test(plain(doc.title)));
    if (isLog) {
      for (const s of entries) {
        const [, num, rest] = cleanName(s.heading).match(DECISION_ENTRY)!;
        add({
          type: "decision",
          name: rest!,
          aliases: [`${num}`, `ADR ${num}`],
          sectionId: s.id,
          anchor: s.anchor,
          parent: null,
          parentRelation: null,
          status: "unknown",
          confidence: 0.85,
          evidence: "numbered entry in a decision log",
          ownsSection: true,
          attrs: { number: num!, ...readAttrs(s) },
        });
      }
    } else {
      const num =
        doc.title.match(/\b(\d{3,4})\b/)?.[1] ??
        doc.path
          .split("/")
          .pop()!
          .match(/^(\d{3,4})/)?.[1];
      const name = cleanName(doc.title.replace(/^adr[\s-]*\d+\s*[:.-]\s*/i, "")) || doc.title;
      const decision = add({
        type: "decision",
        name,
        aliases: num ? [num, `ADR ${num}`, doc.title] : [doc.title],
        sectionId: doc.sections[0]?.id ?? null,
        anchor: { path: doc.path, startLine: 1, endLine: Math.max(1, doc.lineCount) },
        parent: null,
        parentRelation: null,
        status: "unknown",
        confidence: 0.9,
        evidence: "architecture decision record",
        ownsSection: true,
        attrs: { ...(num ? { number: num } : {}), ...readAttrs(null) },
      });
      out.docEntity = decision.key;
    }
  }

  // ---- Any other checkbox is a task (not in feature folders: there they are checklists) ----
  for (const item of folder ? [] : doc.listItems) {
    if (item.checked === null || consumedItems.has(item) || !item.text) continue;
    const heading = all.find((s) => s.id === item.sectionId)?.heading ?? "";
    add({
      type: "task",
      name: shorten(item.text),
      sectionId: item.sectionId,
      anchor: item.anchor,
      parent: null,
      parentRelation: null,
      status: statusOf(item.checked),
      confidence: 0.6,
      evidence: "checkbox",
      ownsSection: false,
      context: heading,
    });
  }

  return out;
}
