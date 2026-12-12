import type { IdeaAnswer, IdeaForm } from "./api";

/** An idea as it is being worked on. Kept in this browser only, so a reload loses nothing. */
export interface IdeaDraft {
  text: string;
  form: IdeaForm | null;
  answers: IdeaAnswer[];
  /** Files added or taken off by hand; the rest follow what Forma suggests. */
  choices: Record<string, boolean>;
  /** The text and answers the form was made from, to know when it is out of date. */
  shapedFrom: string;
}

export const EMPTY_DRAFT: IdeaDraft = {
  text: "",
  form: null,
  answers: [],
  choices: {},
  shapedFrom: "",
};

const KEY = "forma.idea";

export function loadDraft(): IdeaDraft {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<IdeaDraft> | null;
    if (!d || typeof d.text !== "string") return EMPTY_DRAFT;
    const form =
      d.form && Array.isArray(d.form.files) && Array.isArray(d.form.parts) ? d.form : null;
    return {
      text: d.text,
      form,
      answers: Array.isArray(d.answers) ? d.answers : [],
      choices: d.choices && typeof d.choices === "object" ? d.choices : {},
      shapedFrom: typeof d.shapedFrom === "string" ? d.shapedFrom : "",
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveDraft(draft: IdeaDraft) {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Private windows may refuse storage; the page still works until it is closed.
  }
}

export const settled = (answers: readonly IdeaAnswer[]) => answers.filter((a) => a.answer.trim());

export const signature = (text: string, answers: readonly IdeaAnswer[]) =>
  JSON.stringify([text.trim(), settled(answers).map((a) => [a.ask, a.answer.trim()])]);

/** The idea as it was when it was last given form, for leaving an edit. */
export function shapedText(draft: IdeaDraft): string {
  try {
    const [text] = JSON.parse(draft.shapedFrom) as [unknown];
    return typeof text === "string" ? text : draft.text;
  } catch {
    return draft.text;
  }
}

/** The files the prompt asks for: what Forma suggests, with the user's own changes on top. */
export const pickedFiles = (form: IdeaForm, choices: Record<string, boolean>) =>
  form.files.filter((f) => choices[f.path] ?? f.picked).map((f) => f.path);

export const answerTo = (answers: readonly IdeaAnswer[], ask: string) =>
  answers.find((a) => a.ask === ask)?.answer ?? "";

export function withAnswer(answers: readonly IdeaAnswer[], ask: string, answer: string) {
  return answers.some((a) => a.ask === ask)
    ? answers.map((a) => (a.ask === ask ? { ask, answer } : a))
    : [...answers, { ask, answer }];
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
