import { applyEdits, NO_EDITS, type IdeaEdits } from "../../src/idea/edits";
import { pickedFiles, settled } from "../../src/idea/handoff";

/** Shared with the agent's hand-off, so the page and the agent ask for the same files. */
export { pickedFiles, settled };
import type { IdeaAnswer, IdeaForm, IdeaTurn } from "./api";
import { storedChanged } from "./stored";

/** An idea as it is being worked on. Kept in this browser only, so a reload loses nothing. */
export interface IdeaDraft {
  id: string;
  text: string;
  form: IdeaForm | null;
  answers: IdeaAnswer[];
  /** Files added or taken off by hand; the rest follow what Forma suggests. */
  choices: Record<string, boolean>;
  /** The name, features and parts changed by hand, laid over the form. */
  edits: IdeaEdits;
  /** What was asked in this chat, oldest first. */
  turns: IdeaTurn[];
  /** Earlier chats about it, newest first; a new one starts each visit. */
  chats?: IdeaChat[];
  /** The text and answers the form was made from, to know when it is out of date. */
  shapedFrom: string;
  /** The folder on this computer it was started in, which the page follows as the agent writes. */
  folder?: string;
}

export interface IdeaChat {
  /** When it was last asked in. */
  at: number;
  turns: IdeaTurn[];
}

/** Earlier chats kept with an idea. */
export const MAX_CHATS = 8;

/** This chat put with the earlier ones, and `next` (or nothing) made the one asked in. */
export function shelveChat(
  d: Pick<IdeaDraft, "turns" | "chats">,
  next: IdeaChat | null = null,
): Pick<IdeaDraft, "turns" | "chats"> {
  const earlier = (d.chats ?? []).filter((c) => c !== next);
  const shelved = d.turns.length ? [{ at: Date.now(), turns: d.turns }, ...earlier] : earlier;
  return { turns: next?.turns ?? [], chats: shelved.slice(0, MAX_CHATS) };
}

export const newDraft = (text = ""): IdeaDraft => ({
  id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  text,
  form: null,
  answers: [],
  choices: {},
  edits: NO_EDITS,
  turns: [],
  chats: [],
  shapedFrom: "",
});

const KEY = "forma.ideas";
/** Where the one idea was kept before there could be several. */
const OLD_KEY = "forma.idea";
const MAX_IDEAS = 12;
/** Questions kept with an idea; the oldest go first. */
export const MAX_TURNS = 8;

/** What was stored as a draft, or null if it can't be one. */
export function readDraft(raw: unknown): IdeaDraft | null {
  const d = raw as Partial<IdeaDraft> | null;
  if (!d || typeof d !== "object" || typeof d.text !== "string" || !d.text.trim()) return null;
  const form = d.form && Array.isArray(d.form.files) && Array.isArray(d.form.parts) ? d.form : null;
  return {
    id: typeof d.id === "string" ? d.id : newDraft().id,
    text: d.text,
    form,
    answers: Array.isArray(d.answers) ? d.answers : [],
    choices: d.choices && typeof d.choices === "object" ? d.choices : {},
    edits: readEdits(d.edits),
    turns: Array.isArray(d.turns) ? d.turns.filter(isTurn) : [],
    chats: Array.isArray(d.chats)
      ? d.chats
          .filter((c) => c && typeof c.at === "number" && Array.isArray(c.turns))
          .map((c) => ({ at: c.at, turns: c.turns.filter(isTurn) }))
          .filter((c) => c.turns.length)
      : [],
    shapedFrom: typeof d.shapedFrom === "string" ? d.shapedFrom : "",
    ...(typeof d.folder === "string" && d.folder ? { folder: d.folder } : {}),
  };
}

const isTurn = (t: Partial<IdeaTurn> | null) =>
  typeof t?.question === "string" &&
  typeof t.answer === "string" &&
  Array.isArray(t.suggestions) &&
  typeof t.by?.provider === "string";

/** Edits as stored; an idea from before there were any has none. */
function readEdits(raw: unknown): IdeaEdits {
  const e = raw as Partial<IdeaEdits> | null | undefined;
  const items = (x: unknown) => (x && typeof x === "object" ? x : {});
  return {
    ...(typeof e?.name === "string" ? { name: e.name } : {}),
    features: items(e?.features) as IdeaEdits["features"],
    parts: items(e?.parts) as IdeaEdits["parts"],
    ...(e?.rules && typeof e.rules === "object" && !Array.isArray(e.rules)
      ? { rules: e.rules }
      : {}),
  };
}

/** Every idea kept, the one worked on last first. */
export function loadDrafts(): IdeaDraft[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (Array.isArray(list)) return list.map(readDraft).filter((d) => d !== null);
    const old = readDraft(JSON.parse(localStorage.getItem(OLD_KEY) ?? "null"));
    if (!old) return [];
    localStorage.setItem(KEY, JSON.stringify([old]));
    localStorage.removeItem(OLD_KEY);
    return [old];
  } catch {
    return [];
  }
}

function store(drafts: IdeaDraft[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(drafts.slice(0, MAX_IDEAS)));
  } catch {
    // Private windows may refuse storage; the page still works until it is closed.
  }
}

/** Keeps an idea, ahead of the others. One with nothing written is not kept. */
export function saveDraft(draft: IdeaDraft) {
  const others = loadDrafts().filter((d) => d.id !== draft.id);
  store(draft.text.trim() ? [draft, ...others] : others);
}

export function removeDraft(id: string) {
  store(loadDrafts().filter((d) => d.id !== id));
  storedChanged();
}

export function clearDrafts() {
  store([]);
  keepUnsent("");
  storedChanged();
}

/** Adds ideas from a copy saved earlier; one already here stays as it is. Says how many are new. */
export function addDrafts(raw: unknown): number {
  const here = loadDrafts();
  const list = Array.isArray(raw) ? raw.map(readDraft).filter((d) => d !== null) : [];
  const fresh = list
    .filter((d) => !here.some((h) => h.id === d.id))
    .slice(0, MAX_IDEAS - here.length);
  if (fresh.length) {
    store([...here, ...fresh]);
    storedChanged();
  }
  return fresh.length;
}

const UNSENT_KEY = "forma.unsent";

/** Words written for an idea and not given form yet, so closing the box doesn't lose them. */
export function unsentIdea(): string {
  try {
    return sessionStorage.getItem(UNSENT_KEY) ?? "";
  } catch {
    return "";
  }
}
export function keepUnsent(text: string) {
  try {
    if (text.trim()) sessionStorage.setItem(UNSENT_KEY, text);
    else sessionStorage.removeItem(UNSENT_KEY);
  } catch {
    // Without storage the words last as long as the box is open.
  }
}

/** What to call an idea in a list: its name, or how it starts. */
export function draftName(draft: IdeaDraft): string {
  const name = draft.form && applyEdits(draft.form, draft.edits).name;
  if (name) return name;
  const start = draft.text
    .trim()
    .split(/[.!?\n]/)[0]!
    .trim();
  return start.length > 60 ? `${start.slice(0, 60).replace(/\s+\S*$/, "")}…` : start;
}

/** What an idea has come to, beside its name in a list. */
export function draftNote(draft: IdeaDraft): string {
  if (!draft.form) return "Not started";
  const n = pickedFiles(draft.form, draft.choices).length;
  return `${n} ${n === 1 ? "file" : "files"} to write`;
}

export const signature = (text: string, answers: readonly IdeaAnswer[]) =>
  JSON.stringify([text.trim(), settled(answers).map((a) => [a.ask, a.answer.trim()])]);

export const answerTo = (answers: readonly IdeaAnswer[], ask: string) =>
  answers.find((a) => a.ask === ask)?.answer ?? "";

export function withAnswer(answers: readonly IdeaAnswer[], ask: string, answer: string) {
  return answers.some((a) => a.ask === ask)
    ? answers.map((a) => (a.ask === ask ? { ask, answer } : a))
    : [...answers, { ask, answer }];
}

/**
 * The answers with what the agent settled in the folder added: only questions not answered here,
 * so nothing typed on the page is written over. The same array when there is nothing new.
 */
export function withFolderAnswers(
  answers: IdeaAnswer[],
  from: readonly IdeaAnswer[],
): IdeaAnswer[] {
  const add = from.filter((a) => a.answer.trim() && !answerTo(answers, a.ask).trim());
  return add.reduce((all, a) => withAnswer(all, a.ask, a.answer.trim()), answers);
}

/**
 * What to show under "Still open": what was already answered stays in its place above the new
 * questions, so an answer can be changed after the idea is shaped again.
 */
export function questionsToShow(form: IdeaForm, answers: readonly IdeaAnswer[]) {
  const now = new Set(form.questions.map((q) => q.ask));
  const before = settled(answers)
    .filter((a) => !now.has(a.ask))
    .map((a) => ({ ask: a.ask, why: "", options: [] as string[] }));
  return [...before, ...form.questions];
}

const LAST_IDEA_KEY = "forma.lastIdea";
const LAST_PLACE_KEY = "forma.lastPlace";

/** The idea last open in this tab, so a project's bar can lead back to it. */
export function rememberLastIdea(id: string) {
  try {
    sessionStorage.setItem(LAST_IDEA_KEY, id);
    sessionStorage.setItem(LAST_PLACE_KEY, "idea");
  } catch {
    // Without storage there is no way back, only the home page.
  }
}

export function lastIdea(): IdeaDraft | null {
  try {
    const id = sessionStorage.getItem(LAST_IDEA_KEY);
    return (id && loadDrafts().find((d) => d.id === id)) || null;
  } catch {
    return null;
  }
}

/** Where this tab was last: an idea or the project, so the home page leads back to that one. */
export type Place = "idea" | "project";

export function rememberProjectVisit() {
  try {
    sessionStorage.setItem(LAST_PLACE_KEY, "project");
  } catch {
    // As above: only the home page.
  }
}

export function lastPlace(): Place | null {
  try {
    const at = sessionStorage.getItem(LAST_PLACE_KEY);
    return at === "idea" || at === "project" ? at : null;
  } catch {
    return null;
  }
}
