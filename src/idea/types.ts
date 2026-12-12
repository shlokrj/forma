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
  /** The model that shaped it, or null for Forma's own rules. */
  by: { provider: string; model: string } | null;
  /** Why a connected model did not shape it. */
  note?: string;
}

/** Longest idea and answer taken. */
export const MAX_IDEA = 4000;
export const MAX_ANSWER = 500;
export const MAX_ANSWERS = 20;
