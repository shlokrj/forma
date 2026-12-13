/**
 * Forma's own reader: answers a question with no language model, offline and at once
 * (decision 016). It works out what kind of question it is, finds the doc sections that answer
 * it, and quotes their lines with citations. It never writes a sentence of its own about the
 * project, so what it says is always what the docs say.
 */
import path from "node:path";
import type { DocKind } from "../classify/classify.js";
import type { Entity } from "../model/types.js";
import type { Section } from "../parse/types.js";
import {
  about,
  findMentions,
  gaps,
  parseQuestion,
  run,
  type Answer,
  type QueryContext,
} from "../query/index.js";
import type { ScanResult, ScannedDoc } from "../scan.js";
import { conceptWords, concepts } from "../verify/text.js";
import type { AgentEvent } from "./agent.js";
import { explainPart, explainService, pointsAtScreen, wantsSimple, type Seen } from "./screen.js";

export const LOCAL_LABEL = "Forma";
export const LOCAL_MODEL = "built-in reader";

/** Words that name a kind of doc, so "what's the spec?" opens the spec. */
const KIND_WORDS: [DocKind, RegExp][] = [
  ["spec", /\b(spec|specs|specification|requirements? doc)\b/],
  ["roadmap", /\b(roadmap|milestones|release plan)\b/],
  ["plan", /\b(plan|plans)\b/],
  ["architecture", /\b(architecture|system design|how (it|the system) is built)\b/],
  ["design-system", /\b(design system|design tokens|styles?|ui kit)\b/],
  ["progress", /\b(progress|progress log|dev log)\b/],
  ["changelog", /\b(changelog|release notes|what changed)\b/],
  ["adr", /\b(adrs?|decisions?|decision log)\b/],
  ["agent-instructions", /\b(agents?\.md|agent instructions|claude\.md|rules for agents)\b/],
  ["guide", /\b(guide|setup|set up|getting started|install|how to run)\b/],
  ["readme", /\breadme\b/],
];

/** Docs that describe something other than the project: tests' sample repos, examples, vendored code. */
const AUX =
  /(^|\/)(tests?|__tests__|spec\/fixtures|fixtures?|__fixtures__|examples?|samples?|vendor|third[_-]party|node_modules)\//;
const isAux = (p: string) => AUX.test(p);
/** The project's own items first; aux ones only if there is nothing else. */
const ownFirst = <T>(items: T[], pathOf: (t: T) => string | undefined): T[] => {
  const own = items.filter((t) => !isAux(pathOf(t) ?? ""));
  return own.length ? own : items;
};

const OVERVIEW =
  /\b(what (is|does) (this|the) (project|app|repo|thing)|what is this|overview|summary|summari[sz]e|about (this|the) (project|app|repo)|explain (this|the) (project|app|repo)|tell me about (this|the) (project|app|repo))\b/;

interface Passage {
  doc: ScannedDoc;
  heading: string;
  /** Section heading line, and the lines of its own text (not its subsections'). */
  start: number;
  end: number;
  terms: Map<string, number>;
  headingTerms: Set<string>;
}

/** Every section's own text, as passages to rank. */
function passages(scan: ScanResult): Passage[] {
  const out: Passage[] = [];
  for (const doc of scan.docs) {
    const lines = (doc.content ?? "").split(/\r?\n/);
    // A section's own text runs to its first subsection; the subsections are passages of their own.
    const walk = (sections: Section[]) => {
      for (const s of sections) {
        const start = s.anchor.startLine;
        const end = (s.children[0]?.anchor.startLine ?? s.anchor.endLine + 1) - 1;
        out.push(passage(doc, lines, s.heading, start, end));
        walk(s.children);
      }
    };
    const first = doc.sections[0]?.anchor.startLine ?? lines.length + 1;
    if (first > 1) out.push(passage(doc, lines, doc.title, 1, first - 1));
    walk(doc.sections);
  }
  return out.filter((p) => p.terms.size);
}

function passage(
  doc: ScannedDoc,
  lines: string[],
  heading: string,
  start: number,
  end: number,
): Passage {
  const terms = new Map<string, number>();
  for (const c of concepts(lines.slice(start - 1, end).join("\n"))) {
    terms.set(c, (terms.get(c) ?? 0) + 1);
  }
  // concepts() gives each word once; count repeats for weight.
  const text = lines
    .slice(start - 1, end)
    .join("\n")
    .toLowerCase();
  for (const c of terms.keys()) terms.set(c, Math.max(1, text.split(c).length - 1));
  return { doc, heading, start, end, terms, headingTerms: new Set(concepts(heading)) };
}

/** BM25 over section text, with words in the heading or the doc title counting extra. */
function rank(all: Passage[], query: string[]): { p: Passage; score: number; hits: number }[] {
  if (!query.length) return [];
  const n = all.length;
  const avg = all.reduce((s, p) => s + sum(p.terms), 0) / Math.max(n, 1);
  const df = new Map<string, number>();
  for (const q of query)
    df.set(q, all.filter((p) => p.terms.has(q) || p.headingTerms.has(q)).length);
  return all
    .map((p) => {
      let score = 0;
      let hits = 0;
      const len = sum(p.terms);
      for (const q of query) {
        const tf = p.terms.get(q) ?? 0;
        const inHeading = p.headingTerms.has(q);
        if (!tf && !inHeading) continue;
        hits++;
        const idf = Math.log(1 + (n - df.get(q)! + 0.5) / (df.get(q)! + 0.5));
        score +=
          idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (len / avg))) + (inHeading ? 1.5 : 0));
      }
      // A passage that has all the question's words beats one that repeats one of them.
      const aux = isAux(p.doc.path) ? 0.3 : 1;
      return { p, score: score * (hits / query.length) * aux, hits };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

/** A Markdown line as plain text: no list markers, checkboxes, heading marks or table pipes. */
function plain(line: string): string {
  const t = line.trim();
  if (/^\|?\s*:?-{3,}/.test(t)) return "";
  if (t.startsWith("|")) {
    const cells = t
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
    return cells.length >= 2 ? `${cells[0]}: ${cells.slice(1).join(", ")}` : (cells[0] ?? "");
  }
  return (
    t
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/^#{1,6}\s+/, "")
      .replace(/^([-*+]|\d+[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/^>\s?/, "")
      // Decision records' fields read as sentences: "Context: …".
      .replace(
        /^(context|decision|consequences|later|status):\s+/,
        (k) => k[0]!.toUpperCase() + k.slice(1),
      )
      .trim()
  );
}

/** The lines of a passage that answer best: most of the question's words, earliest first. */
function bestLines(p: Passage, query: string[], max = 2): { line: number; text: string }[] {
  const lines = (p.doc.content ?? "").split(/\r?\n/);
  const scored: { line: number; text: string; score: number }[] = [];
  let fence = false;
  for (let i = p.start; i <= p.end; i++) {
    const raw = lines[i - 1] ?? "";
    if (/^\s*(```|~~~)/.test(raw)) fence = !fence;
    if (fence || (i === p.start && /^#{1,6}\s/.test(raw))) continue;
    const text = plain(raw);
    if (text.length < 4) continue;
    const have = new Set(concepts(text));
    const score = query.filter((q) => have.has(q)).length;
    scored.push({ line: i, text, score });
  }
  const top = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.line - b.line);
  const chosen = (top.length ? top : scored).slice(0, max);
  const prose = chosen.some((c) => c.text.endsWith(":")) ? proseLines(p.doc) : null;
  return chosen
    .sort((a, b) => a.line - b.line)
    .map(({ line, text }) => ({ line, text: clip(prose ? withItems(prose, line) : text) }));
}

const clip = (s: string, max = 260) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const cite = (p: string, line: number) => `[${p}:${line}]`;

/** The doc's first real paragraph line and its main headings. */
function docSummary(doc: ScannedDoc): string {
  const lines = (doc.content ?? "").split(/\r?\n/);
  let first: { line: number; text: string } | null = null;
  let fence = false;
  let inFrontMatter = lines[0]?.trim() === "---";
  for (let i = 1; i <= lines.length; i++) {
    const raw = lines[i - 1] ?? "";
    if (inFrontMatter) {
      if (i > 1 && raw.trim() === "---") inFrontMatter = false;
      continue;
    }
    if (/^\s*(```|~~~)/.test(raw)) fence = !fence;
    if (/^#{2,6}\s/.test(raw)) break;
    if (fence || /^#\s/.test(raw) || /^\s*[|>-]/.test(raw)) continue;
    // A line of HTML (a centred logo, a badge) is layout, not the opening sentence.
    if (/^\s*</.test(raw)) continue;
    const text = plain(raw);
    if (text.length >= 20) {
      first = { line: i, text };
      break;
    }
  }
  const heads = doc.sections
    .flatMap((s) => (s.depth === 1 ? s.children : [s]))
    .slice(0, 6)
    .map((s) => s.heading);
  const out = [
    `**${doc.title}** (${doc.path}) ${heads.length ? `covers ${listing(heads)}` : "is short"}. ${cite(doc.path, 1)}`,
  ];
  if (first) out.push(`${clip(first.text)} ${cite(doc.path, first.line)}`);
  return out.join(" ");
}

const STATUS_WORDS: Record<string, string> = {
  done: "done",
  "in-progress": "in progress",
  planned: "planned",
  open: "not started",
};

/** Lines outside code blocks, 1-based, as plain text; fenced lines (a Mermaid diagram) are left out. */
function proseLines(doc: ScannedDoc): Map<number, { raw: string; text: string }> {
  const out = new Map<number, { raw: string; text: string }>();
  let fence = false;
  (doc.content ?? "").split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      return;
    }
    if (!fence) out.set(i + 1, { raw, text: plain(raw) });
  });
  return out;
}

const isItem = (raw: string) => /^\s*([-*+]|\d+[.)])\s+/.test(raw);

/** A line that ends in a colon introduces a list: bring its first items along. */
function withItems(prose: Map<number, { raw: string; text: string }>, line: number): string {
  const text = prose.get(line)?.text ?? "";
  if (!text.endsWith(":")) return text;
  const items: string[] = [];
  for (let i = line + 1; items.length < 3 && prose.has(i); i++) {
    const l = prose.get(i)!;
    if (!l.raw.trim()) {
      if (items.length) break;
      continue;
    }
    if (!isItem(l.raw)) break;
    items.push(l.text.replace(/[.;]$/, ""));
  }
  return items.length ? `${text} ${items.join("; ")}.` : text.replace(/:$/, ".");
}

/** A part's own words: the first lines under its heading, else the line that defines it. */
function ownLines(scan: ScanResult, e: Entity): { path: string; line: number; text: string }[] {
  const name = e.name.toLowerCase();
  for (const src of e.sources) {
    const a = src.anchor;
    const doc = scan.docs.find((d) => d.path === a.path);
    if (!doc) continue;
    const prose = proseLines(doc);
    const own: { path: string; line: number; text: string }[] = [];
    const heading = /^#{1,6}\s/.test(prose.get(a.startLine)?.raw ?? "");
    for (let i = heading ? a.startLine + 1 : a.startLine; i <= a.endLine && own.length < 2; i++) {
      const l = prose.get(i);
      if (!l || /^#{1,6}\s/.test(l.raw) || l.text.length < 4) continue;
      own.push({ path: a.path, line: i, text: withItems(prose, i) });
      // A list it introduces is in that line now.
      if (l.text.endsWith(":")) break;
    }
    if (own.length) return own;
  }
  // Drawn only in a diagram: the table row or line elsewhere in its docs that starts with its name.
  for (const p of new Set(e.sources.map((s) => s.anchor.path))) {
    const doc = scan.docs.find((d) => d.path === p);
    if (!doc) continue;
    const prose = proseLines(doc);
    for (const [line, l] of prose) {
      const t = l.text.toLowerCase();
      if (/^#{1,6}\s/.test(l.raw) || !t.startsWith(name)) continue;
      if (!/^[\s:(—–-]/.test(t.slice(name.length)) || t.length < name.length + 8) continue;
      return [{ path: p, line, text: withItems(prose, line) }];
    }
  }
  return [];
}

/** "How does Authentication work?": what it is, what it uses and is made of, where it stands. */
function describe(cx: QueryContext, scan: ScanResult, e: Entity): string {
  const at = (x: Entity) => {
    const a = x.sources[0]?.anchor;
    return a ? ` ${cite(a.path, a.startLine)}` : "";
  };
  const names = (xs: Entity[]) => listing(xs.map((x) => `**${x.name}**`));
  const out = cx.out.get(e.id) ?? [];
  const inc = cx.in.get(e.id) ?? [];
  const ends = (rels: typeof out, type: string, side: "source" | "target") =>
    rels
      .filter((r) => r.type === type)
      .map((r) => cx.byId.get(r[side]))
      .filter((x): x is Entity => Boolean(x));

  const kind = e.type === "ui-component" ? "screen in the design system" : e.type;
  const progress = e.progress
    ? `, ${e.progress.done} of ${e.progress.total} ${e.progress.of ?? "items"} done`
    : "";
  const status =
    e.type === "feature" || e.type === "milestone"
      ? `, ${STATUS_WORDS[e.status] ?? e.status}${progress}`
      : "";
  const lines = [`**${e.name}** is a ${kind}${status}.${at(e)}`];

  const uses = ends(out, "depends_on", "target");
  const usedBy = ends(inc, "depends_on", "source");
  const designs = ends(out, "designed_in", "target");
  const decisions = ends(out, "decided_by", "target");
  const rel: string[] = [];
  if (uses.length) rel.push(`It uses ${names(uses)}.`);
  if (usedBy.length) rel.push(`${names(usedBy)} ${usedBy.length === 1 ? "uses" : "use"} it.`);
  if (designs.length) rel.push(`Its screens are ${names(designs)}.`);
  if (decisions.length) {
    rel.push(`The decision behind it: ${names(decisions)}.`);
  }
  if (rel.length) lines.push(rel.join(" "));

  // A feature is its requirements; a component, its own lines in the docs.
  const reqs = ends(inc, "part_of", "source").filter((x) => x.type === "requirement");
  if (reqs.length) {
    const shown = reqs.slice(0, 6).map((r) => {
      const tick = r.status === "done" ? "done" : "not yet";
      return `- ${r.name} (${tick})${at(r)}`;
    });
    const more = reqs.length > 6 ? `\n- and ${reqs.length - 6} more` : "";
    lines.push(`What it has to do:\n${shown.join("\n")}${more}`);
  } else {
    // Its own words: the first lines under its heading, or the line that defines it.
    const own = ownLines(scan, e);
    if (own.length) lines.push(own.map((l) => `${clip(l.text)} ${cite(l.path, l.line)}`).join(" "));
    const details = e.facts
      .slice(0, 3)
      .map((f) => `${f.key}: ${f.value} ${cite(f.anchor.path, f.anchor.startLine)}`);
    if (details.length) lines.push(details.join(". "));
  }

  const alert = cx.findings
    .get(e.id)
    ?.find((f) => f.status === "contradicted" || f.status === "missing" || f.status === "stale");
  if (alert) {
    lines.push(
      `Watch out: ${alert.message} ${cite(alert.claim.anchor.path, alert.claim.anchor.startLine)}`,
    );
  }
  return lines.join("\n\n");
}

/** "What should I build next?": the first roadmap milestone with work left, and its open tasks. */
function buildNext(cx: QueryContext): string | null {
  const milestones = ownFirst(
    cx.model.entities.filter((e) => e.type === "milestone"),
    (m) => m.sources[0]?.anchor.path,
  ).sort(
    (a, b) =>
      (a.sources[0]?.anchor.path ?? "").localeCompare(b.sources[0]?.anchor.path ?? "") ||
      Number(a.attrs?.order ?? 0) - Number(b.attrs?.order ?? 0),
  );
  for (const m of milestones) {
    const tasks = (cx.in.get(m.id) ?? [])
      .filter((r) => r.type === "scheduled_in")
      .map((r) => cx.byId.get(r.source))
      .filter((t): t is Entity => Boolean(t));
    const open = tasks.filter((t) => t.status !== "done");
    if (!open.length) continue;
    const at = (x: Entity) => {
      const a = x.sources[0]?.anchor;
      return a ? ` ${cite(a.path, a.startLine)}` : "";
    };
    const shown = open.slice(0, 6).map((t) => `- ${t.name}${at(t)}`);
    const more = open.length > 6 ? `\n- and ${open.length - 6} more` : "";
    return `Next on the roadmap is **${m.name}**, with ${open.length} of ${tasks.length} left.${at(m)}\n\n${shown.join("\n")}${more}`;
  }
  return null;
}

const lowerFirst = (s: string) => (s ? s[0]!.toLowerCase() + s.slice(1) : s);

/** An answer from the rules as a few lines: the summary and the first items, cited. */
function brief(a: Answer, max = 6): string {
  const items = a.groups.flatMap((g) => g.items).slice(0, max);
  const total = a.groups.reduce((n, g) => n + g.total, 0);
  const lines = items.map((i) => {
    const c = i.cite[0];
    return `- ${i.label}: ${i.why}${c ? ` ${cite(c.path, c.startLine)}` : ""}`;
  });
  const more = total > items.length ? `\n\nThe full list of ${total} is below.` : "";
  return `${a.summary}${lines.length ? `\n${lines.join("\n")}` : ""}${more}`;
}

const listing = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** Answer a question from the docs alone. Emits the same events as the model agent. */
export async function* localAnswer(
  tc: { scan: ScanResult; cx: QueryContext },
  question: string,
  seen?: Seen | null,
): AsyncGenerator<AgentEvent> {
  const { scan, cx } = tc;
  yield { type: "start", provider: LOCAL_LABEL, model: LOCAL_MODEL };
  const low = question.toLowerCase();

  // "Explain this": what is on screen (decision 030), unless the question names something else.
  const naming = seen?.subject && low.includes(seen.name.toLowerCase());
  if (seen && (pointsAtScreen(question) || naming)) {
    const named = findMentions(cx, question).find(
      (m) => m.target.kind === "entity" && m.score >= 10,
    );
    const onScreen = seen.subject?.kind === "entity" ? seen.subject.entity.id : null;
    if (!named || (named.target.kind === "entity" && named.target.id === onScreen)) {
      const text = yield* explainScreen(tc, seen, wantsSimple(question));
      if (text) {
        yield { type: "answer", text };
        return;
      }
    }
  }
  let query = concepts(question).filter((c) => !QUESTION_WORDS.has(c));
  for (const x of EXPAND) {
    if (!x.when.test(low)) continue;
    query = query.filter((q) => !x.drop.includes(q));
    for (const a of x.add) if (!query.includes(a)) query.push(a);
  }
  // Concepts are stemmed ("expir"); steps show the words as written ("expiry").
  const wordFor = new Map([
    ...conceptWords(EXPAND.map((x) => x.words).join(" ")),
    ...conceptWords(question),
  ]);
  const parts: string[] = [];
  /** Set when an answer is whole on its own: quoting search hits under it only adds noise. */
  let whole = false;
  const used = new Set<string>();
  const usedSections = new Set<string>();

  // What is this project? The readme's opening and what the docs describe.
  if (OVERVIEW.test(low)) {
    const readme =
      scan.docs.find((d) => d.classification.kind === "readme" && !d.path.includes("/")) ??
      scan.docs.find((d) => d.classification.kind === "readme");
    if (readme) {
      yield { type: "step", tool: "read_doc", label: `Read ${readme.path}` };
      parts.push(docSummary(readme));
      used.add(readme.path);
    }
    const src = (e: Entity) => e.sources[0]?.anchor.path;
    const features = ownFirst(
      cx.model.entities.filter((e) => e.type === "feature"),
      src,
    );
    const components = ownFirst(
      cx.model.entities.filter((e) => e.type === "component"),
      src,
    );
    // Read from the code (decision 028): what a model said it does, and its parts.
    const code = scan.codeMap;
    if (!features.length && !components.length && code?.parts.length) {
      yield { type: "step", tool: "list", label: "Listed the parts of the code" };
      const lines = code.parts
        .filter((p) => p.kind !== "config")
        // Where programs start first, then the biggest.
        .sort((a, b) => Number(!a.entries.length) - Number(!b.entries.length) || b.lines - a.lines)
        .slice(0, 8)
        .map((p) => {
          const at = p.entries[0] ?? p.key[0]?.path ?? p.files[0];
          const what = p.summary ? `: ${p.summary}` : "";
          return `- **${p.title ?? p.name}** (\`${p.folder || "top level"}\`)${what}${at ? ` ${cite(at, 1)}` : ""}`;
        });
      const built = code.frameworks.length ? `, built with ${listing(code.frameworks)}` : "";
      const lead = `${code.about ? `${code.about} ` : ""}It has ${code.files.toLocaleString("en-US")} source files${built}. Its parts:`;
      parts.push([lead, ...lines].join("\n"));
    }
    if (features.length || components.length) {
      yield { type: "step", tool: "list", label: "Listed the features and components" };
      const f = features
        .slice(0, 8)
        .map((e) => `${e.name} ${cite(e.sources[0]!.anchor.path, e.sources[0]!.anchor.startLine)}`);
      const c = components.slice(0, 8).map((e) => e.name);
      if (f.length) parts.push(`Features the docs describe:\n${f.map((x) => `- ${x}`).join("\n")}`);
      if (c.length)
        parts.push(`It is built from ${listing(c)}${components.length > 8 ? " and more" : ""}.`);
    }
  }

  // Questions the rules read (what a change affects, what's left, lists): their answer, short.
  const parsed = parseQuestion(cx, question);
  if (!("reason" in parsed) && parsed.query.kind !== "about") {
    yield {
      type: "step",
      tool: parsed.query.kind,
      label: `Worked out ${lowerFirst(parsed.understood)}`,
    };
    parts.push(brief(run(cx, parsed.query)));
  } else if (/\bnext\b|\bshould (i|we) (build|work on|do)\b|\bwhere to start\b/.test(low)) {
    yield { type: "step", tool: "open_work", label: "Read the roadmap for what's next" };
    parts.push(buildNext(cx) ?? brief(gaps(cx)));
    whole = true;
  } else if (/\bto ?do\b|\bwhat'?s left\b|\bremaining\b/.test(low)) {
    yield { type: "step", tool: "open_work", label: "Checked what's left to build" };
    parts.push(brief(gaps(cx)));
    whole = true;
  }

  // "What's the spec?": the doc of that kind.
  const kind = KIND_WORDS.find(([, re]) => re.test(low))?.[0];
  const kindDocs = kind
    ? ownFirst(
        scan.docs.filter((d) => d.classification.kind === kind),
        (d) => d.path,
      )
    : [];
  if (kindDocs.length && !parts.length) {
    for (const doc of kindDocs.slice(0, 2)) {
      yield { type: "step", tool: "read_doc", label: `Read ${doc.path}` };
      parts.push(docSummary(doc));
      used.add(doc.path);
    }
    // "spec" is answered by the spec itself: search for the rest of the question only.
    const kindTerms = new Set(concepts(low.match(KIND_WORDS.find(([k]) => k === kind)![1])![0]));
    query = query.filter((q) => !kindTerms.has(q));
    if (kindDocs.length > 2) {
      parts.push(
        `Also: ${kindDocs
          .slice(2, 8)
          .map((d) => d.path)
          .join(", ")}.`,
      );
    }
  }

  // A part of the project named in the question: what the model knows about it.
  const mention = findMentions(cx, question).find(
    // Whole names score 10 and up; a few shared words score less.
    (m) => m.target.kind === "entity" && m.score >= 10,
  );
  // Skipped when the rules already answered about it.
  if (
    mention?.target.kind === "entity" &&
    !("reason" in parsed ? false : parsed.query.kind !== "about")
  ) {
    yield { type: "step", tool: "about", label: `Looked up ${mention.label}` };
    const e = cx.byId.get(mention.target.id);
    if (e) {
      parts.push(describe(cx, scan, e));
      // Its own section is quoted above; don't quote it again below.
      const src = e.sources[0]?.anchor;
      if (src) usedSections.add(`${src.path}:${src.startLine}`);
    } else {
      parts.push(about(cx, mention.target).summary);
    }
  }

  // The sections that answer best, in their own words.
  if (query.length && parts.length < 2 && !whole) {
    const shown = query.map((q) => wordFor.get(q) ?? q).join(", ");
    yield { type: "step", tool: "search", label: `Searched the docs for “${shown}”` };
    const ranked = rank(passages(scan), query);
    const best = ranked[0]?.score ?? 0;
    const picked = ranked
      .filter(
        (r) =>
          r.score >= best * 0.35 &&
          !(used.has(r.p.doc.path) && r.p.start === 1) &&
          !usedSections.has(`${r.p.doc.path}:${r.p.start}`),
      )
      .slice(0, parts.length ? 3 : 4);
    if (picked.length) {
      for (const d of new Set(picked.map((r) => r.p.doc.path))) {
        yield { type: "step", tool: "read_doc", label: `Read ${d}` };
      }
      const items = picked.flatMap(({ p }) => {
        const lines = bestLines(p, query);
        if (!lines.length) return [];
        const quote = lines.map((l) => `${l.text} ${cite(p.doc.path, l.line)}`).join(" ");
        return [`- **${p.heading}** (${path.basename(p.doc.path)}): ${quote}`];
      });
      if (items.length) {
        parts.push(
          `${parts.length ? "The docs also say:" : "What the docs say:"}\n${items.join("\n")}`,
        );
      }
    }
  }

  if (!parts.length) {
    const names = cx.model.entities
      .filter((e) => e.type === "feature" || e.type === "component")
      .slice(0, 4)
      .map((e) => e.name);
    yield {
      type: "answer",
      text: `The docs don't mention that.${names.length ? ` Try asking about ${listing(names)}, or name a doc such as the spec or the roadmap.` : ""}`,
    };
    return;
  }
  yield { type: "answer", text: parts.join("\n\n") };
}

/** What is on screen, in Forma's own words; null when there is nothing to say beyond the overview. */
async function* explainScreen(
  tc: { scan: ScanResult; cx: QueryContext },
  seen: Seen,
  simple: boolean,
): AsyncGenerator<AgentEvent, string | null> {
  const { scan, cx } = tc;
  const s = seen.subject;
  if (s?.kind === "part") {
    yield {
      type: "step",
      tool: "about",
      label: `Looked at ${s.part.title ?? s.part.name} in the code`,
    };
    return explainPart(s.part, s.map, simple);
  }
  if (s?.kind === "service") {
    yield { type: "step", tool: "about", label: `Looked at ${s.service.name}` };
    return explainService(s.service, s.map);
  }
  if (s?.kind === "entity") {
    yield { type: "step", tool: "about", label: `Looked up ${s.entity.name}` };
    return describe(cx, scan, s.entity);
  }
  if (s?.kind === "file" && s.isDoc) {
    const doc = scan.docs.find((d) => d.path === s.path)!;
    yield { type: "step", tool: "read_doc", label: `Read ${doc.path}` };
    const out = [docSummary(doc)];
    if (s.line) {
      const p = passages({ ...scan, docs: [doc] }).find(
        (x) => x.start <= s.line! && s.line! <= x.end,
      );
      if (p && p.start > 1) {
        const prose = proseLines(doc);
        const lines = [...prose].filter(([n]) => n > p.start && n <= p.end).slice(0, 3);
        if (lines.length) {
          out.push(
            `Where you are, **${p.heading}**: ${lines.map(([n, l]) => `${clip(l.text)} ${cite(doc.path, n)}`).join(" ")}`,
          );
        }
      }
    }
    return out.join("\n\n");
  }
  if (s?.kind === "file") {
    const part = scan.codeMap?.parts.find((p) => p.files.includes(s.path));
    yield { type: "step", tool: "read_code", label: `Looked at ${s.path}` };
    const at = cite(s.path, s.line ?? 1);
    return part
      ? `\`${s.path}\` is a file in **${part.title ?? part.name}**. ${at}\n\n${explainPart(part, scan.codeMap, simple)}`
      : `\`${s.path}\` is a source file of the project. ${at}`;
  }
  return null;
}

/**
 * What some questions mean in the docs' words: "how long do sessions last" is answered by lines
 * about expiry, lifetimes and timeouts.
 */
const EXPAND: { when: RegExp; drop: string[]; add: string[]; words: string }[] = [
  {
    when: /\bhow long\b|\blasts?\b|\bduration\b|\bexpir/,
    drop: concepts("long length last lasts"),
    add: concepts("expiry lifetime duration ttl timeout"),
    words: "expiry lifetime duration ttl timeout",
  },
  {
    when: /\bhow (many|much)\b|\blimits?\b|\bmax(imum)?\b/,
    drop: concepts("many much"),
    add: concepts("limit maximum"),
    words: "limit maximum",
  },
  {
    when: /\bwhere\b.*\b(stored?|kept|saved|live|lives)\b/,
    drop: [],
    add: concepts("store storage database"),
    words: "store storage database",
  },
];

/** Words of a question that say what kind of question it is, not what it is about. */
const QUESTION_WORDS = new Set(
  concepts(
    "what whats how does do did is are where which why when who explain tell describe show give list mean means work works working use used happen happens anything something thing things project app repo doc docs documentation say says said about know me we us our i you my",
  ),
);
