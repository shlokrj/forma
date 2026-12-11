/**
 * Finding what a question is about: a doc, a source file, or an entity named in it.
 */
import type { Entity, EntityType } from "../model/types.js";
import { concepts, stem } from "../verify/text.js";
import { displayName, shortLabel, type QueryContext } from "./context.js";
import type { Target } from "./types.js";

export interface Mention {
  target: Target;
  label: string;
  type?: EntityType;
  /** The words of the question that named it. */
  text: string;
  /** Higher is surer: paths, then whole names, then most of a name's words. */
  score: number;
}

/** Lower case, apostrophes dropped ("aren't" → "arent"), anything else that is not a word → space. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const stemmed = (norm: string) => norm.split(" ").filter(Boolean).map(stem).join(" ");

/** How much a type is worth when names tie: questions are more often about the big pieces. */
const TYPE_RANK: Record<EntityType, number> = {
  feature: 6,
  component: 6,
  milestone: 5,
  decision: 5,
  "ui-component": 5,
  requirement: 3,
  task: 2,
  event: 1,
};

/** Names that are also the words for a kind of thing ("Tasks"), easily mistaken for that word. */
const TYPE_WORDS = new Set(
  [
    "feature",
    "requirement",
    "task",
    "component",
    "decision",
    "milestone",
    "event",
    "doc",
    "code",
    "file",
    "test",
  ].map(stem),
);

interface NameIndex {
  /** Normalized name (also stemmed) → entities with that name. */
  names: Map<string, Entity[]>;
  longest: number;
  /** Each name (and alias) with its concepts, for matching by words. */
  named: [Entity, string, string[]][];
  /** How many names each concept appears in, and how many names there are. */
  df: Map<string, number>;
  total: number;
}

const indexes = new WeakMap<QueryContext, NameIndex>();

function nameIndex(cx: QueryContext): NameIndex {
  const cached = indexes.get(cx);
  if (cached) return cached;
  const names = new Map<string, Entity[]>();
  let longest = 1;
  const add = (key: string, e: Entity) => {
    if (!key) return;
    const list = names.get(key) ?? [];
    if (!list.includes(e)) list.push(e);
    names.set(key, list);
    longest = Math.max(longest, key.split(" ").length);
  };
  const named: [Entity, string, string[]][] = [];
  const df = new Map<string, number>();
  for (const e of cx.model.entities) {
    if (e.type === "event") continue;
    for (const name of [e.name, ...e.aliases]) {
      const cs = concepts(name);
      if (cs.length) named.push([e, name, cs]);
      for (const c of new Set(cs)) df.set(c, (df.get(c) ?? 0) + 1);
      const norm = normalize(name);
      // Statements of more than a dozen words are matched by their words, not as a phrase.
      if (norm.split(" ").length > 12) continue;
      add(norm, e);
      add(stemmed(norm), e);
    }
    const short = shortLabel(e);
    if (short) add(normalize(short), e);
  }
  const index = { names, longest, named, df, total: named.length };
  indexes.set(cx, index);
  return index;
}

const better = (a: Entity, b: Entity) =>
  TYPE_RANK[b.type] - TYPE_RANK[a.type] || b.confidence - a.confidence;

/**
 * What a question names, surest first. Paths are found as written; entity names as whole phrases
 * (case, plurals and endings aside), or failing that by most of their words.
 */
export function findMentions(cx: QueryContext, question: string): Mention[] {
  const found: Mention[] = [];

  // Paths: docs and source files, as given or by the end of their path.
  for (const m of question.matchAll(
    /[\w@.-]*[\w-]\/[\w@./-]*\w|[\w@-][\w@.-]*\.[a-z0-9]{1,6}\b/gi,
  )) {
    const raw = m[0].replace(/^\.\//, "");
    const target = findPath(cx, raw);
    if (target) found.push({ target, label: target.path, text: m[0], score: 100 });
  }

  // Entity names as phrases of the question.
  const { names, longest } = nameIndex(cx);
  const original = question
    .replace(/['’]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const qWords = original.map((w) => w.toLowerCase());
  const taken = new Array<boolean>(qWords.length).fill(false);
  for (let n = Math.min(longest, qWords.length); n >= 1; n--) {
    for (let i = 0; i + n <= qWords.length; i++) {
      if (taken.slice(i, i + n).some(Boolean)) continue;
      const phrase = qWords.slice(i, i + n).join(" ");
      const hits = names.get(phrase) ?? names.get(stemmed(phrase));
      if (!hits?.length) continue;
      if (n === 1 && !standsAsName(original, i)) continue;
      const e = [...hits].sort(better)[0]!;
      for (let k = i; k < i + n; k++) taken[k] = true;
      found.push({
        target: { kind: "entity", id: e.id },
        label: displayName(e),
        type: e.type,
        text: original.slice(i, i + n).join(" "),
        score: 10 * n + TYPE_RANK[e.type],
      });
    }
  }

  // Failing that, the entity sharing most of its words with the question.
  if (!found.length) {
    const fuzzy = byWords(cx, question);
    if (fuzzy) found.push(fuzzy);
  }
  return found.sort((a, b) => b.score - a.score);
}

/** A one-word name counts unless it is also a word for a kind of thing ("tasks") used as one. */
function standsAsName(original: string[], i: number): boolean {
  const w = original[i]!;
  if (STOP_NAMES.has(w.toLowerCase())) return false;
  if (!TYPE_WORDS.has(stem(w.toLowerCase()))) return true;
  const before = original[i - 1]?.toLowerCase();
  return (
    /^[A-Z]/.test(w) || (before !== undefined && /^(in|for|of|on|to|change|changing)$/.test(before))
  );
}

/** Short everyday words that are sometimes also an entity's whole name. */
const STOP_NAMES = new Set(["a", "an", "the", "is", "it", "what", "which", "if", "i", "we", "do"]);

/** Words of a question that say what kind of question it is, not what it is about. */
const QUESTION_CONCEPTS = new Set(
  concepts(
    `what which where who how why when show list tell about affect affected impact change changes
     break depend uses use used implemented built build done finished complete missing gap gaps left
     remaining open planned progress feature requirement task component decision milestone doc code
     file happen happens anything everything still yet need needs`,
  ),
);

/**
 * The entity whose name the question covers most, words weighted by how rare they are among names.
 * One rare word is enough for a feature, component or milestone ("webauthn" for "WebAuthn
 * Authentication"); requirements and tasks, being sentences, need two words.
 */
function byWords(cx: QueryContext, question: string): Mention | null {
  const asked = new Set(concepts(question).filter((c) => !QUESTION_CONCEPTS.has(c)));
  if (!asked.size) return null;
  const index = nameIndex(cx);
  const weight = (c: string) => Math.log(1 + index.total / (index.df.get(c) ?? 1));
  let best: { e: Entity; cover: number; shared: number; text: string } | null = null;
  for (const [e, name, cs] of index.named) {
    const shared = cs.filter((c) => asked.has(c));
    const big = TYPE_RANK[e.type] >= 5;
    if (shared.length < (big ? 1 : 2) || (!big && cs.length < 2)) continue;
    const cover = shared.reduce((t, c) => t + weight(c), 0) / cs.reduce((t, c) => t + weight(c), 0);
    if (cover < (big ? 0.5 : 0.6)) continue;
    if (
      !best ||
      cover > best.cover + 1e-9 ||
      (Math.abs(cover - best.cover) < 1e-9 &&
        (shared.length > best.shared || (shared.length === best.shared && better(e, best.e) < 0)))
    ) {
      best = { e, cover, shared: shared.length, text: name };
    }
  }
  if (!best) return null;
  return {
    target: { kind: "entity", id: best.e.id },
    label: displayName(best.e),
    type: best.e.type,
    text: best.text,
    score: Math.round(best.cover * 10),
  };
}

/** A doc or source file by its path, or by the end of it when only one file ends that way. */
export function findPath(
  cx: QueryContext,
  raw: string,
): { kind: "doc" | "code"; path: string } | null {
  const p = raw.replace(/^\/+/, "").replace(/[.,;:]+$/, "");
  if (cx.docTitles.has(p)) return { kind: "doc", path: p };
  if (cx.codePathSet.has(p)) return { kind: "code", path: p };
  const tail = `/${p}`;
  const docs = [...cx.docTitles.keys()].filter((d) => d.endsWith(tail));
  if (docs.length === 1) return { kind: "doc", path: docs[0]! };
  const code = cx.codePaths.filter((c) => c.endsWith(tail));
  if (code.length === 1) return { kind: "code", path: code[0]! };
  return null;
}
