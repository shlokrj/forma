import type React from "react";
import { DOC_KIND_LABELS, DOC_KINDS } from "../../src/classify/classify";
import type { DocKind, EntityType, WorkStatus } from "./api";

/**
 * Pastel swatches after Figma's five hues, plus a few between them and a neutral. Each is a pair:
 * a light tint and a deep tone, drawn as a soft two-stop gradient like a paint chip. Text never sits
 * on the deep tone; it marks things beside the text.
 */
export const SWATCHES = {
  apricot: ["#FFE3CC", "#EE7D52"],
  coral: ["#FFDCD5", "#E9573F"],
  lilac: ["#E6E1FF", "#7C6CF2"],
  plum: ["#F5DDF8", "#B556C9"],
  sky: ["#D8F0FF", "#2F9BE0"],
  mint: ["#D2F4E3", "#1FA86B"],
  lemon: ["#FFF1C2", "#E0A100"],
  rose: ["#FFDDE8", "#E3578A"],
  sea: ["#D3F1EE", "#1A9A90"],
  fog: ["#ECEEF2", "#8A92A0"],
  slate: ["#E2E5EB", "#454D5C"],
} as const satisfies Record<string, readonly [string, string]>;
export type Swatch = keyof typeof SWATCHES;

/** A swatch's light tint and deep tone as the page's theme has them, for washes and lines. */
export const tintOf = (s: Swatch) => `var(--${s})`;
export const deepOf = (s: Swatch) => `var(--${s}-deep)`;

/** The soft chip a swatch is drawn as: light in the upper left, deep in the lower right. */
export const swatchFill = (s: Swatch) =>
  `radial-gradient(120% 120% at 28% 22%, ${SWATCHES[s][0]} 0%, ${SWATCHES[s][1]} 100%)`;

/** What a kind's card needs: --kind for lines and marks, --kind-light for washes, --kind-fill for chips. */
export const swatchVars = (s: Swatch) =>
  ({
    "--kind": deepOf(s),
    "--kind-light": tintOf(s),
    "--kind-fill": swatchFill(s),
  }) as React.CSSProperties;

export const KIND_SWATCH: Record<DocKind, Swatch> = {
  readme: "slate",
  spec: "apricot",
  plan: "lilac",
  roadmap: "mint",
  architecture: "sky",
  "design-system": "rose",
  progress: "lemon",
  adr: "plum",
  "agent-instructions": "sea",
  changelog: "fog",
  guide: "coral",
  other: "fog",
};

/** The deep tone of each doc kind, for lines and marks. */
export const KIND_COLORS = Object.fromEntries(
  Object.entries(KIND_SWATCH).map(([k, s]) => [k, SWATCHES[s][1]]),
) as Record<DocKind, string>;

export const kindLabel = (kind: DocKind) => DOC_KIND_LABELS[kind];

/** Kinds in display order. */
export const KIND_ORDER: readonly DocKind[] = DOC_KINDS;

/** Entities reuse the swatch of the doc kind they come from. */
export const ENTITY_SWATCH: Record<EntityType, Swatch> = {
  feature: KIND_SWATCH.spec,
  requirement: KIND_SWATCH.spec,
  component: KIND_SWATCH.architecture,
  "ui-component": KIND_SWATCH["design-system"],
  decision: KIND_SWATCH.adr,
  milestone: KIND_SWATCH.roadmap,
  task: KIND_SWATCH.plan,
  event: KIND_SWATCH.progress,
};

export const ENTITY_COLORS = Object.fromEntries(
  Object.entries(ENTITY_SWATCH).map(([k, s]) => [k, SWATCHES[s][1]]),
) as Record<EntityType, string>;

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

/** What a part read from the code is (decision 028): from its folder, files and imports. */
export const CODE_KINDS = [
  "web",
  "server",
  "data",
  "cli",
  "worker",
  "module",
  "shared",
  "infra",
  "config",
  "service",
] as const;
export type CodeKind = (typeof CODE_KINDS)[number];

const CODE_KIND_NAMES: Record<CodeKind, [string, string]> = {
  web: ["web app", "web app"],
  server: ["server", "server"],
  data: ["data", "data"],
  cli: ["command line", "command line"],
  worker: ["background work", "background work"],
  module: ["module", "modules"],
  shared: ["shared code", "shared code"],
  infra: ["infrastructure", "infrastructure"],
  config: ["setup", "setup"],
  service: ["service", "services"],
};

export const CODE_KIND_SWATCH: Record<CodeKind, Swatch> = {
  web: "rose",
  server: "sky",
  data: "lemon",
  cli: "slate",
  worker: "plum",
  module: "lilac",
  shared: "sea",
  infra: "coral",
  config: "fog",
  service: "mint",
};

/** Read from the code rather than the docs. */
export const isFromCode = (e: { attrs: Record<string, string> }) => e.attrs.origin === "code";

const codeKind = (e: { attrs: Record<string, string> }): CodeKind =>
  (CODE_KINDS as readonly string[]).includes(e.attrs.kind ?? "")
    ? (e.attrs.kind as CodeKind)
    : "module";

/** The group an entity is shown in: its type, or for a part of the code, its kind. */
export interface EntityKind {
  key: string;
  label: string;
  plural: string;
  swatch: Swatch;
}

export function kindOfEntity(e: { type: EntityType; attrs: Record<string, string> }): EntityKind {
  if (isFromCode(e)) {
    const k = codeKind(e);
    const [label, plural] = CODE_KIND_NAMES[k];
    return { key: k, label, plural, swatch: CODE_KIND_SWATCH[k] };
  }
  const label = ENTITY_LABELS[e.type];
  return { key: e.type, label, plural: `${label}s`, swatch: ENTITY_SWATCH[e.type] };
}

/** Order of the groups: docs' types first as before, then the kinds of code. */
export const KIND_KEY_ORDER: readonly string[] = [
  "feature",
  "component",
  "ui-component",
  "decision",
  ...CODE_KINDS,
];
