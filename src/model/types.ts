import type { SourceAnchor } from "../parse/types.js";

export type EntityType =
  | "feature"
  | "requirement"
  | "task"
  | "component"
  | "ui-component"
  | "decision"
  | "milestone"
  | "event";

/** Work status, rolled up from checkboxes where possible. */
export type WorkStatus = "done" | "in-progress" | "planned" | "open" | "unknown";

export interface EntitySource {
  anchor: SourceAnchor;
  /** Section of the doc that defines or mentions the entity. */
  sectionId: string | null;
  /** The rule that produced this source, in plain words. */
  evidence: string;
}

export interface Fact {
  key: string;
  value: string;
  anchor: SourceAnchor;
}

export interface EventItem {
  text: string;
  anchor: SourceAnchor;
}

export interface Entity {
  /** Stable id: `<type>:<slug>`. */
  id: string;
  type: EntityType;
  name: string;
  /** Other names the entity goes by in the docs. */
  aliases: string[];
  /** 0–1. Combined from every source that produced the entity. */
  confidence: number;
  sources: EntitySource[];
  status: WorkStatus;
  /** Free-form attributes: date, version, decision status, order in a roadmap, … */
  attrs: Record<string, string>;
  /** Key/value facts the docs state about the entity (from tables). */
  facts: Fact[];
  /** Bullet points of a progress entry. */
  items: EventItem[];
  /** For features and milestones: how much of their work is checked off, and of what. */
  progress?: { done: number; total: number; of?: "requirements" | "tasks" };
}

export type RelationType =
  /** requirement → feature, component → component group */
  | "part_of"
  /** task → milestone */
  | "scheduled_in"
  /** feature/component → component */
  | "depends_on"
  /** feature → ui-component */
  | "designed_in"
  /** component/feature → decision */
  | "decided_by"
  /** task → feature/requirement */
  | "tracks"
  /** event → anything it talks about */
  | "mentions"
  /** any other explicit link between entities */
  | "references";

export interface Relation {
  id: string;
  type: RelationType;
  source: string;
  target: string;
  confidence: number;
  /** Where the relation comes from: a link, a diagram arrow, a mention, nesting. */
  sources: EntitySource[];
}

/** A named design value, such as `color.primary = #2f5bea`, from a design-system doc. */
export interface DesignToken {
  name: string;
  value: string;
  anchor: SourceAnchor;
}

export interface ProjectModel {
  entities: Entity[];
  relations: Relation[];
  /** Design tokens from design-system docs, in doc order. */
  tokens: DesignToken[];
}
