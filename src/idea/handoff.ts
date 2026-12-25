/**
 * The hand-off: an idea as it leaves the browser for the project folder (decision 045), and what
 * an agent is told and checked against there. Pure, so the web app, the CLI and the MCP server
 * all read it the same way. The file itself is `.forma/idea.json`; `folder.ts` reads and writes it.
 */
import type { ScanResult } from "../scan.js";
import type { DocKind } from "../classify/classify.js";
import type { EntityType } from "../model/types.js";
import { buildPrompt } from "./brief.js";
import { applyEdits, NO_EDITS, type IdeaEdits } from "./edits.js";
import type { IdeaAnswer, IdeaFile, IdeaForm, IdeaQuestion, IdeaRule } from "./types.js";

export const HANDOFF_VERSION = 1;
/** Where the hand-off lives in a project folder. */
export const HANDOFF_PATH = ".forma/idea.json";

export interface IdeaHandoff {
  forma: "idea";
  version: number;
  /** The idea in the user's own words. */
  text: string;
  /** The form as Forma shaped it; `edits` are laid over it. */
  form: IdeaForm;
  answers: IdeaAnswer[];
  /** Files added or taken off by hand; the rest follow what Forma suggests. */
  choices: Record<string, boolean>;
  edits: IdeaEdits;
  /** When it was last written, as an ISO date. */
  at: string;
}

/** Answers with something in them. */
export const settled = (answers: readonly IdeaAnswer[]) => answers.filter((a) => a.answer.trim());

/** The files the prompt asks for: what Forma suggests, with the user's own changes on top. */
export const pickedFiles = (form: IdeaForm, choices: Record<string, boolean>) =>
  form.files.filter((f) => choices[f.path] ?? f.picked).map((f) => f.path);

export function makeHandoff(d: {
  text: string;
  form: IdeaForm;
  answers?: readonly IdeaAnswer[];
  choices?: Record<string, boolean>;
  edits?: IdeaEdits;
}): IdeaHandoff {
  return {
    forma: "idea",
    version: HANDOFF_VERSION,
    text: d.text,
    form: d.form,
    answers: settled(d.answers ?? []),
    choices: { ...d.choices },
    edits: d.edits ?? NO_EDITS,
    at: new Date().toISOString(),
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A hand-off read from a file, or why it can't be one. */
export function readHandoff(raw: unknown): IdeaHandoff | { error: string } {
  if (!isObject(raw) || raw.forma !== "idea")
    return { error: `${HANDOFF_PATH} is not an idea Forma wrote` };
  if (typeof raw.version !== "number" || raw.version > HANDOFF_VERSION)
    return { error: `${HANDOFF_PATH} is from a newer Forma; update Forma to read it` };
  const form = raw.form;
  if (
    typeof raw.text !== "string" ||
    !isObject(form) ||
    !Array.isArray(form.files) ||
    !Array.isArray(form.features) ||
    !Array.isArray(form.parts) ||
    !Array.isArray(form.questions)
  )
    return { error: `${HANDOFF_PATH} is missing the idea or its form` };
  const answers = Array.isArray(raw.answers)
    ? raw.answers.filter(
        (a): a is IdeaAnswer =>
          isObject(a) && typeof a.ask === "string" && typeof a.answer === "string",
      )
    : [];
  const choices: Record<string, boolean> = {};
  if (isObject(raw.choices))
    for (const [k, v] of Object.entries(raw.choices)) if (typeof v === "boolean") choices[k] = v;
  const edits =
    isObject(raw.edits) && isObject(raw.edits.features) && isObject(raw.edits.parts)
      ? (raw.edits as unknown as IdeaEdits)
      : NO_EDITS;
  return {
    forma: "idea",
    version: raw.version,
    text: raw.text,
    form: form as unknown as IdeaForm,
    answers,
    choices,
    edits,
    at: typeof raw.at === "string" ? raw.at : "",
  };
}

/** The form with the user's edits laid over it, as the idea page shows it. */
export const formOf = (h: IdeaHandoff) => applyEdits(h.form, h.edits);

export const openQuestions = (h: IdeaHandoff): IdeaQuestion[] => {
  const done = new Set(settled(h.answers).map((a) => a.ask));
  return formOf(h).questions.filter((q) => !done.has(q.ask));
};

/** The prompt, exactly as the idea page builds it. */
export function promptOf(h: IdeaHandoff): string {
  const form = formOf(h);
  return buildPrompt({
    idea: h.text,
    form,
    picked: pickedFiles(form, h.choices),
    answers: settled(h.answers),
  });
}

export interface Brief {
  name: string | null;
  idea: string;
  summary: string;
  features: IdeaForm["features"];
  parts: IdeaForm["parts"];
  settled: IdeaAnswer[];
  open: IdeaQuestion[];
  rules: IdeaRule[];
  /** The docs to write, in the order the prompt asks for them. */
  files: Pick<IdeaFile, "path" | "kind" | "why" | "covers" | "shape">[];
}

/** What the agent is told: the prompt's content, as data. */
export function briefOf(h: IdeaHandoff): Brief {
  const form = formOf(h);
  const picked = pickedFiles(form, h.choices);
  return {
    name: form.name,
    idea: h.text,
    summary: form.summary,
    features: form.features,
    parts: form.parts,
    settled: settled(h.answers),
    open: openQuestions(h),
    rules: form.rules ?? [],
    files: form.files
      .filter((f) => picked.includes(f.path))
      .map(({ path, kind, why, covers, shape }) => ({ path, kind, why, covers, shape })),
  };
}

/**
 * Records what the user settled in the agent's chat. Only a question Forma asked can be answered,
 * matched without regard to case or the punctuation at its end; anything else is refused, with
 * the questions that are open.
 */
export function withAnswer(
  h: IdeaHandoff,
  question: string,
  answer: string,
): IdeaHandoff | { error: string } {
  const plain = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[\s?.!]+$/, "");
  const asked = formOf(h).questions.find((q) => plain(q.ask) === plain(question));
  if (!asked) {
    const open = openQuestions(h).map((q) => `- ${q.ask}`);
    return {
      error: `Forma didn't ask "${question.trim()}".${
        open.length ? ` The open questions are:\n${open.join("\n")}` : " Nothing is open."
      }`,
    };
  }
  if (!answer.trim()) return { error: "The answer is empty." };
  const answers = h.answers.some((a) => a.ask === asked.ask)
    ? h.answers.map((a) => (a.ask === asked.ask ? { ask: asked.ask, answer: answer.trim() } : a))
    : [...h.answers, { ask: asked.ask, answer: answer.trim() }];
  return { ...h, answers, at: new Date().toISOString() };
}

/** What Forma made of one of the docs it asked for. */
export interface DocCheck {
  path: string;
  /** written: there and read as the kind asked for; off: there, but not read as asked. */
  state: "written" | "missing" | "off" | "elsewhere";
  /** What Forma read in it, or what is wrong, in a sentence. */
  note: string;
  /** Where it was written, if not where it was asked for. */
  at?: string;
}

export interface DocsCheck {
  files: DocCheck[];
  /** Docs in the folder the idea didn't ask for. */
  more: string[];
  /** Picked files written and read as asked. */
  done: number;
  total: number;
}

const KIND_NAMES: Record<DocKind, string> = {
  readme: "a readme",
  spec: "a spec",
  plan: "a plan",
  roadmap: "a roadmap",
  architecture: "an architecture doc",
  "design-system": "a design system",
  progress: "a progress log",
  adr: "a decision record",
  "agent-instructions": "agent instructions",
  changelog: "a changelog",
  guide: "a guide",
  other: "a plain doc",
};

const kindName = (k: DocKind) => KIND_NAMES[k];

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a doc of each kind is there to hold, when it has an outline: what Forma draws from it. */
const HOLDS: Partial<Record<DocKind, [EntityType, string]>> = {
  spec: ["requirement", "requirements"],
  architecture: ["component", "parts"],
  roadmap: ["milestone", "milestones"],
  adr: ["decision", "decisions"],
  "design-system": ["ui-component", "components"],
};

const typesIn = (scan: ScanResult, path: string) => {
  const by = new Map<string, number>();
  for (const e of scan.model.entities)
    if (e.sources.some((s) => s.anchor.path === path)) by.set(e.type, (by.get(e.type) ?? 0) + 1);
  return by;
};

/** What the model drew from one doc, in words: "3 features and 9 requirements". */
function yieldOf(scan: ScanResult, path: string): string {
  const by = typesIn(scan, path);
  const words: Record<string, [string, string]> = {
    feature: ["feature", "features"],
    requirement: ["requirement", "requirements"],
    task: ["task", "tasks"],
    component: ["part", "parts"],
    "ui-component": ["screen part", "screen parts"],
    decision: ["decision", "decisions"],
    milestone: ["milestone", "milestones"],
    event: ["entry", "entries"],
  };
  const out = [...by].map(([t, n]) => count(n, ...(words[t] ?? [t, `${t}s`])));
  return out.length < 2 ? out.join("") : `${out.slice(0, -1).join(", ")} and ${out.at(-1)}`;
}

/**
 * The docs the idea asked for, checked against a scan of the folder: which are written and read
 * as the kind asked for, which are missing, and which Forma reads as something else. Says only
 * what the scan shows.
 */
export function checkDocs(h: IdeaHandoff, scan: ScanResult): DocsCheck {
  const brief = briefOf(h);
  const byPath = new Map(scan.docs.map((d) => [d.path, d]));
  const base = (p: string) => p.split("/").at(-1)!.toLowerCase();
  const used = new Set<string>();
  const files = brief.files.map((f): DocCheck => {
    let doc = byPath.get(f.path);
    let at: string | undefined;
    if (!doc) {
      doc = scan.docs.find((d) => !used.has(d.path) && base(d.path) === base(f.path));
      if (doc) at = doc.path;
    }
    if (!doc) return { path: f.path, state: "missing", note: "Not written yet." };
    used.add(doc.path);
    const kind = doc.classification.kind;
    const drawn = yieldOf(scan, doc.path);
    const read = drawn ? `Forma read ${drawn} in it.` : "Forma read nothing from it to draw.";
    if (f.kind !== "other" && kind !== f.kind)
      return {
        path: f.path,
        state: "off",
        at,
        note: `Forma reads it as ${kindName(kind)}, not ${kindName(f.kind)}. Follow the outline asked for.${drawn ? ` ${read}` : ""}`,
      };
    const holds = f.shape ? HOLDS[f.kind] : undefined;
    if (holds && !typesIn(scan, doc.path).get(holds[0]))
      return {
        path: f.path,
        state: "off",
        at,
        note: `Forma finds no ${holds[1]} in it to draw. Follow the outline asked for.${drawn ? ` ${read}` : ""}`,
      };
    if (at) return { path: f.path, state: "elsewhere", at, note: `Written at ${at}. ${read}` };
    return { path: f.path, state: "written", note: read };
  });
  const asked = new Set([...brief.files.map((f) => f.path), ...used]);
  return {
    files,
    more: scan.docs.map((d) => d.path).filter((p) => !asked.has(p) && !p.startsWith(".forma/")),
    done: files.filter((f) => f.state === "written").length,
    total: files.length,
  };
}

/** One of the idea's parts or features, and the name the docs give it, or null if they don't. */
export interface Landed {
  name: string;
  in: string | null;
}

/** The idea, as far as the docs written so far draw it (the live loop's map). */
export interface IdeaInDocs {
  parts: Landed[];
  features: Landed[];
  /** What the docs have that the idea doesn't. */
  more: { parts: string[]; features: string[] };
}

const words = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** Same words, or every word of one in the other ("Server" and "API server"). */
function sameThing(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return false;
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  return small.every((w) => big.includes(w));
}

/**
 * Which of the idea's parts and features the docs in the folder already draw, by name: exactly
 * the same words, or all of one's words in the other. Each thing in the docs answers for one of
 * the idea's at most. Nothing is matched by meaning, so a part named otherwise is reported missing
 * rather than guessed.
 */
export function ideaInDocs(h: IdeaHandoff, scan: ScanResult): IdeaInDocs {
  const form = formOf(h);
  const match = (asked: { name: string }[], type: "component" | "feature") => {
    const found = scan.model.entities.filter((e) => e.type === type);
    const used = new Set<string>();
    const landed = asked.map(({ name }): Landed => {
      const hit =
        found.find((e) => !used.has(e.id) && words(e.name).join(" ") === words(name).join(" ")) ??
        found.find(
          (e) => !used.has(e.id) && [e.name, ...e.aliases].some((n) => sameThing(n, name)),
        );
      if (hit) used.add(hit.id);
      return { name, in: hit?.name ?? null };
    });
    return { landed, more: found.filter((e) => !used.has(e.id)).map((e) => e.name) };
  };
  const parts = match(form.parts, "component");
  const features = match(form.features, "feature");
  return {
    parts: parts.landed,
    features: features.landed,
    more: { parts: parts.more, features: features.more },
  };
}
