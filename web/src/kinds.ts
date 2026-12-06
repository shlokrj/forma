import { DOC_KIND_LABELS, DOC_KINDS } from "../../src/classify/classify";
import type { DocKind, EntityType, WorkStatus } from "./api";

/** Folder-tab colors. Each passes 4.5:1 contrast with white tab text. */
export const KIND_COLORS: Record<DocKind, string> = {
  readme: "#2E3A4F",
  spec: "#2D5BD8",
  plan: "#7A44B8",
  roadmap: "#0E7A70",
  architecture: "#A14D12",
  "design-system": "#B8327F",
  progress: "#2B7A3A",
  adr: "#5B5390",
  "agent-instructions": "#0B6E8A",
  changelog: "#6B6459",
  guide: "#56751C",
  other: "#6B7686",
};

export const kindLabel = (kind: DocKind) => DOC_KIND_LABELS[kind];

/** Kinds in display order. */
export const KIND_ORDER: readonly DocKind[] = DOC_KINDS;

/** Entity tabs reuse the doc-kind colors of the docs they come from. */
export const ENTITY_COLORS: Record<EntityType, string> = {
  feature: KIND_COLORS.spec,
  requirement: KIND_COLORS.spec,
  component: KIND_COLORS.architecture,
  "ui-component": KIND_COLORS["design-system"],
  decision: KIND_COLORS.adr,
  milestone: KIND_COLORS.roadmap,
  task: KIND_COLORS.plan,
  event: KIND_COLORS.progress,
};

export const ENTITY_LABELS: Record<EntityType, string> = {
  feature: "feature",
  requirement: "requirement",
  component: "component",
  "ui-component": "design component",
  decision: "decision",
  milestone: "milestone",
  task: "task",
  event: "progress entry",
};

export const STATUS_LABELS: Record<WorkStatus, string> = {
  done: "Done",
  "in-progress": "In progress",
  planned: "Planned",
  open: "Not started",
  unknown: "No status",
};
