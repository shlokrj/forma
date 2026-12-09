import type { EntityType, WorkStatus } from "../model/types.js";
import type { SourceAnchor } from "../parse/types.js";
import type { VerifyStatus } from "../verify/types.js";

/** Something a question can be about: an entity of the model, a doc, or a source file. */
export type Target =
  { kind: "entity"; id: string } | { kind: "doc"; path: string } | { kind: "code"; path: string };

/** A question in a form the model can answer. Questions in words are parsed into one. */
export type Query =
  /** What is affected if the target changes. */
  | { kind: "impact"; target: Target }
  /** Requirements (or tasks) the code does not show as built. */
  | { kind: "gaps"; scope?: string; type?: "requirement" | "task" }
  /** Entities of a type, optionally in a status and within a feature or milestone. */
  | { kind: "list"; type?: EntityType; status?: WorkStatus[]; scope?: string }
  /** Everything about one target: where it is described, what it connects to, where it is built. */
  | { kind: "about"; target: Target };

export interface AnswerItem {
  ref: Target;
  /** Entity name or path. */
  label: string;
  type?: EntityType;
  status?: WorkStatus;
  /** The most important check on it, if any. */
  check?: VerifyStatus;
  /** One plain sentence: why it is in the answer. */
  why: string;
  /** Steps from what the question is about. 0 for the target itself. */
  depth: number;
  /** Where the answer comes from: doc lines, or code. Every item cites at least one. */
  cite: SourceAnchor[];
}

export interface AnswerGroup {
  id: string;
  title: string;
  items: AnswerItem[];
  /** How many items there are in all; more than `items.length` when the list was cut. */
  total: number;
}

export interface Answer {
  query: Query;
  /** One or two sentences that answer the question. */
  summary: string;
  /** What the question is about, if it is about something. */
  focus: Target[];
  groups: AnswerGroup[];
  /** Entities and relations to light up in graph views. */
  highlight: { entities: string[]; relations: string[] };
}
