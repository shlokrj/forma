import type { DocKind } from "../classify/classify.js";

/** Something the user settled: a question Forma asked, and what they said. */
export interface IdeaAnswer {
  ask: string;
  answer: string;
}

/** Something the project does for the people who use it. */
export interface IdeaFeature {
  name: string;
  what: string;
  /** Left for after the first version, by the user; in the first version otherwise. */
  later?: boolean;
}

/** A part the project probably needs, and the parts it relies on, by name. */
export interface IdeaPart {
  name: string;
  what: string;
  uses: string[];
}

/** Something the idea leaves undecided. */
export interface IdeaQuestion {
  ask: string;
  /** What depends on the answer. */
  why: string;
  /** Likely answers to pick from; the user can always write their own. */
  options: string[];
}

/** A change worth making to the idea: a feature to add, or one of its own to leave out. */
export interface IdeaSuggestion {
  /**
   * Add a feature, leave one out, have one of the docs say something (a rule), settle one of the
   * open questions (answer), or call the project something (name).
   */
  do: "add" | "drop" | "rule" | "answer" | "name";
  /** The feature's name; for one to leave out, as the idea has it; the question, for an answer. */
  name: string;
  /** What it does; the rule; the answer; the project's name. */
  what: string;
  /** What it is good for, in this project. */
  why: string;
  /** For a rule: the doc it goes in, as the prompt names it ("AGENTS.md"). */
  file?: string;
}

/** Something one of the docs should say, which the user took up from Amro. */
export interface IdeaRule {
  name: string;
  /** The rule, as the doc should say it. */
  text: string;
  file: string;
}

/** Something asked about the idea, and what came back. */
export interface IdeaTurn {
  question: string;
  answer: string;
  suggestions: IdeaSuggestion[];
  by: { provider: string; model: string };
}

/** A Markdown file worth writing for this project. */
export interface IdeaFile {
  path: string;
  /** The kind of doc Forma will read it as. */
  kind: DocKind;
  why: string;
  /** What it should say, for this project. */
  covers: string[];
  /** Suggested from the start; the others are there to add. */
  picked: boolean;
  /** An outline in the form Forma's rules read exactly. */
  shape?: string;
}

/** An idea given form: what Forma understood, what is open, and the docs to write. */
export interface IdeaForm {
  /** The project's name, when the idea gives one. */
  name: string | null;
  summary: string;
  features: IdeaFeature[];
  parts: IdeaPart[];
  questions: IdeaQuestion[];
  files: IdeaFile[];
  /** Worth adding, though the idea doesn't ask for it. Not in a form from before there were any. */
  suggestions?: IdeaSuggestion[];
  /** What the docs should say, taken up from Amro (only ever from the user's edits). */
  rules?: IdeaRule[];
  /** The model that shaped it, or null for Forma's own rules. */
  by: { provider: string; model: string } | null;
  /** Why a connected model did not shape it. */
  note?: string;
}

/** Longest idea and answer taken. */
export const MAX_IDEA = 4000;
export const MAX_ANSWER = 500;
export const MAX_ANSWERS = 20;
/** Longest question taken, about an idea or a project. */
export const MAX_QUESTION = 500;
