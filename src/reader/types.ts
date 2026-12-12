/**
 * What a language model read in one doc (decision 019). Plain data: the web app imports these
 * types, so nothing here may use `node:*`.
 */
import type { DocKind } from "../classify/classify.js";

/** The kinds of thing a model is asked to find. Requirements and tasks are read by rules. */
export const READ_TYPES = [
  "feature",
  "component",
  "ui-component",
  "milestone",
  "decision",
] as const;
export type ReadType = (typeof READ_TYPES)[number];

export interface ReadItem {
  type: ReadType;
  name: string;
  /** The line the model says names or defines the item; checked against the doc. */
  line: number;
  /** One sentence in the model's words. Shown as the model's, never as the doc's. */
  summary?: string;
  /** Features and milestones: done, in-progress or planned, only when the doc says so. */
  status?: string;
  /** Milestones: a date or quarter the doc gives. */
  date?: string;
  /** Names of components the item relies on. */
  uses?: string[];
  /** A component inside a bigger one, or a piece of UI that belongs to a feature. */
  partOf?: string;
  /** Decisions: what the decision is about. */
  affects?: string[];
  aliases?: string[];
}

export interface DocReading {
  /** What the doc is, overall. */
  kind?: DocKind;
  items: ReadItem[];
  /** The model that read it, as people know it ("gemini-2.5-flash"). */
  model: string;
}

/** How reading the open project with a model is going, sent to the page. */
export interface ReadingStatus {
  state: "reading" | "done" | "failed";
  /** Provider and model, e.g. "Google Gemini", "gemini-2.5-flash". */
  provider: string;
  model: string;
  /** Docs the model has read (from the cache too), and how many it will read. */
  read: number;
  total: number;
  /** Docs it could not read; the rules' reading stands for them. */
  failed: number;
  error?: string;
}
