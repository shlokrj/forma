/**
 * Candidates from what a model read in a doc (decision 019), in the same shape the rules produce,
 * so merging, relations and roll-ups work the same. The model names the things; the doc's own
 * structure still gives their extent, their requirements and tasks, and their checkboxes.
 */
import type { DocListItem, Section, SourceAnchor } from "../parse/types.js";
import type { DocReading, ReadItem, ReadType } from "../reader/types.js";
import {
  flatten,
  plain,
  REQUIREMENT_HEADING,
  rowAnchor,
  type Candidate,
  type CandidateEdge,
  type DocExtraction,
  type ExtractInputDoc,
  type NameEdge,
} from "./extract.js";
import { sameName } from "./normalize.js";
import type { EntityType, Fact, WorkStatus } from "./types.js";

const TYPE_WORD: Record<ReadType, string> = {
  feature: "a feature",
  component: "a component",
  "ui-component": "a piece of UI",
  milestone: "a milestone",
  decision: "a decision",
};

/** The doc's word for a status, as one Forma knows. */
function workStatus(s: string | undefined): WorkStatus {
  if (!s) return "unknown";
  if (/^(done|complete|completed|shipped|finished|released|live)$/.test(s)) return "done";
  if (/^(in[- ]progress|ongoing|started|active|wip|current)$/.test(s)) return "in-progress";
  if (/^(planned|next|later|todo|to do|not started|future|upcoming|proposed)$/.test(s))
    return "planned";
  return "unknown";
}

const statusOf = (checked: boolean | null): WorkStatus =>
  checked === true ? "done" : checked === false ? "open" : "unknown";

const shorten = (text: string, max = 140) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

const contains = (outer: SourceAnchor, line: number) =>
  line >= outer.startLine && line <= outer.endLine;

/** Whether the rules' reading of a candidate is kept beside the model's: what rules read exactly. */
const keptFromRules = (c: Candidate) =>
  c.type === "event" || c.evidence === "box in a mermaid diagram";

export function extractFromReading(
  doc: ExtractInputDoc,
  reading: DocReading,
  rules: DocExtraction,
): DocExtraction {
  const kept = rules.candidates.filter(keptFromRules);
  const keptKeys = new Set(kept.map((c) => c.key));
  const out: DocExtraction = {
    docPath: doc.path,
    candidates: [...kept],
    edges: rules.edges.filter((e) => keptKeys.has(e.from) && keptKeys.has(e.to)),
    nameEdges: [],
    docEntity: null,
    tokens: rules.tokens,
  };
  const by = reading.model;
  const sections = flatten(doc.sections);
  const sectionAt = new Map(sections.map((s) => [s.anchor.startLine, s]));
  const itemAt = new Map(doc.listItems.map((i) => [i.anchor.startLine, i]));
  const headingOf = (id: string | null) => sections.find((s) => s.id === id)?.heading ?? "";

  const factsIn = (s: Section): Fact[] =>
    doc.tables
      .filter((t) => contains(s.anchor, t.anchor.startLine) && t.header.length >= 2)
      .flatMap((t) =>
        t.rows.flatMap((r, i) =>
          r[0] ? [{ key: r[0], value: r.slice(1).join(" | "), anchor: rowAnchor(t, i) }] : [],
        ),
      );

  // 1. One candidate per item, anchored to the section, list item or sentence it names.
  interface Placed {
    item: ReadItem;
    cand: Candidate;
    section?: Section;
    listItem?: DocListItem;
  }
  const placed: Placed[] = [];
  let order = 0;
  reading.items.forEach((item, i) => {
    const section = sectionAt.get(item.line);
    const listItem = section ? undefined : itemAt.get(item.line);
    const paragraph =
      section || listItem ? undefined : doc.paragraphs.find((p) => contains(p.anchor, item.line));
    const anchor: SourceAnchor = section?.anchor ??
      listItem?.anchor ??
      paragraph?.anchor ?? { path: doc.path, startLine: item.line, endLine: item.line };
    const attrs: Record<string, string> = {};
    if (section) {
      const p = doc.paragraphs.find((p) => p.sectionId === section.id);
      if (p && item.type !== "milestone") attrs.description = p.text;
    }
    if (item.summary) attrs.summary = item.summary;
    if (item.type === "milestone") {
      attrs.order = String(order++);
      if (item.date) attrs.date = item.date;
    }
    const aliases = [...(item.aliases ?? [])];
    if (item.type === "decision") {
      if (item.status) attrs.status = item.status;
      const num = (section?.heading ?? listItem?.text ?? "").match(/^\D{0,6}(\d{3,4})\b/)?.[1];
      if (num) {
        attrs.number = num;
        aliases.push(num, `ADR ${num}`);
      }
    }
    const cand: Candidate = {
      key: `${doc.path}#read${i}`,
      type: item.type,
      name: item.name,
      aliases,
      docPath: doc.path,
      sectionId: section?.id ?? listItem?.sectionId ?? paragraph?.sectionId ?? null,
      anchor,
      parent: null,
      parentRelation: null,
      status:
        item.type === "feature" || item.type === "milestone" ? workStatus(item.status) : "unknown",
      attrs,
      facts: section ? factsIn(section) : [],
      items: [],
      confidence: section ? 0.85 : listItem ? 0.75 : 0.7,
      evidence: `read as ${TYPE_WORD[item.type]} by ${by}`,
      ownsSection: Boolean(section),
      context: "",
    };
    out.candidates.push(cand);
    placed.push({
      item,
      cand,
      ...(section ? { section } : {}),
      ...(listItem ? { listItem } : {}),
    });
  });

  // A doc whose title section is one item is about that item: links to the doc point at it.
  const top = doc.sections.length === 1 ? doc.sections[0] : undefined;
  const whole = placed.find((p) => p.section && p.section === top);
  if (whole) out.docEntity = whole.cand.key;
  else if (placed.length === 1 && placed[0]!.item.type === "decision")
    out.docEntity = placed[0]!.cand.key;

  // 2. List items belong to the smallest item around them: requirements of a feature, tasks of
  //    a milestone, details of a component. Other checkboxes are tasks of their own.
  const anchors = new Set(placed.flatMap((p) => (p.listItem ? [p.listItem] : [])));
  const owners = placed.filter((p) => p.section || p.listItem);
  const ownerOf = (li: DocListItem): Placed | undefined =>
    owners
      .filter(
        (p) =>
          contains(p.cand.anchor, li.anchor.startLine) &&
          (!p.listItem || li.depth > p.listItem.depth),
      )
      .sort(
        (a, b) =>
          a.cand.anchor.endLine -
          a.cand.anchor.startLine -
          (b.cand.anchor.endLine - b.cand.anchor.startLine),
      )[0];
  let n = 0;
  const child = (
    li: DocListItem,
    type: EntityType,
    parent: Candidate | null,
    evidence: string,
    confidence: number,
  ) => {
    const heading = headingOf(li.sectionId);
    out.candidates.push({
      key: `${doc.path}#item${n++}`,
      type,
      name: shorten(li.text),
      aliases: [],
      docPath: doc.path,
      sectionId: li.sectionId,
      anchor: li.anchor,
      parent: parent?.key ?? null,
      parentRelation: parent ? (type === "requirement" ? "part_of" : "scheduled_in") : null,
      status: statusOf(li.checked),
      attrs: {},
      facts: [],
      items: [],
      confidence,
      evidence,
      ownsSection: false,
      context: heading,
    });
  };
  for (const li of doc.listItems) {
    if (!li.text || anchors.has(li)) continue;
    const owner = ownerOf(li);
    const t = owner?.cand.type;
    if (t === "milestone" && (li.depth === 1 || li.checked !== null)) {
      child(
        li,
        "task",
        owner!.cand,
        li.checked !== null ? "checkbox in a milestone" : "item in a milestone",
        li.checked !== null ? 0.85 : 0.6,
      );
    } else if (
      t === "feature" &&
      (li.checked !== null ||
        /\b(shall|must)\b/i.test(li.text) ||
        (li.depth === 1 && REQUIREMENT_HEADING.test(plain(headingOf(li.sectionId)))))
    ) {
      child(
        li,
        "requirement",
        owner!.cand,
        li.checked !== null ? "checkbox in a feature section" : "item in a feature section",
        0.8,
      );
    } else if ((t === "component" || t === "ui-component") && li.sectionId === owner?.section?.id) {
      owner!.cand.items.push({ text: li.text, anchor: li.anchor });
    } else if (li.checked !== null) {
      child(li, "task", null, "checkbox", 0.6);
    }
  }

  // 3. Relations the model named: within the doc by name, else across docs once merged.
  const inDoc = (name: string, types: EntityType[]) =>
    placed.find((p) => types.includes(p.cand.type) && sameName(p.cand.name, name))?.cand;
  const relate = (
    from: Candidate,
    toName: string,
    toTypes: EntityType[],
    type: CandidateEdge["type"],
    reverse: boolean,
    evidence: string,
  ) => {
    const anchor = { ...from.anchor, endLine: from.anchor.startLine };
    const target = inDoc(toName, toTypes);
    if (target === from) return;
    if (target) {
      out.edges.push({
        from: reverse ? target.key : from.key,
        to: reverse ? from.key : target.key,
        type,
        anchor,
        evidence,
        confidence: 0.75,
      });
    } else {
      const edge: NameEdge = {
        from: from.key,
        toName,
        toTypes,
        type,
        anchor,
        evidence,
        confidence: 0.7,
        ...(reverse ? { reverse } : {}),
      };
      out.nameEdges!.push(edge);
    }
  };
  for (const { item, cand } of placed) {
    for (const u of item.uses ?? [])
      if (item.type === "feature" || item.type === "component" || item.type === "ui-component")
        relate(cand, u, ["component"], "depends_on", false, `${by}: ${item.name} uses ${u}`);
    if (item.partOf && item.type === "component")
      relate(
        cand,
        item.partOf,
        ["component"],
        "part_of",
        false,
        `${by}: ${item.name} is part of ${item.partOf}`,
      );
    if (item.partOf && item.type === "ui-component")
      relate(
        cand,
        item.partOf,
        ["feature"],
        "designed_in",
        true,
        `${by}: ${item.name} belongs to ${item.partOf}`,
      );
    if (item.type === "decision")
      for (const a of item.affects ?? [])
        relate(
          cand,
          a,
          ["feature", "component", "ui-component"],
          "decided_by",
          true,
          `${by}: decision about ${a}`,
        );
  }
  return out;
}
