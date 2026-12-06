import type { ParsedDoc, Section } from "../parse/types.js";
import { featureFolder } from "../model/folders.js";

export const DOC_KINDS = [
  "readme",
  "spec",
  "plan",
  "roadmap",
  "architecture",
  "design-system",
  "progress",
  "adr",
  "agent-instructions",
  "changelog",
  "guide",
  "other",
] as const;

export type DocKind = (typeof DOC_KINDS)[number];

export interface Classification {
  kind: DocKind;
  /** 0–1. How strongly the signals point at `kind`. */
  confidence: number;
  /** Human-readable signals that led to the result, strongest first. */
  reasons: string[];
}

const isKind = (v: unknown): v is DocKind =>
  typeof v === "string" && (DOC_KINDS as readonly string[]).includes(v);

/** Exact file names (lowercased, extension included) that settle the kind. */
const EXACT_FILES: Record<string, DocKind> = {
  "agents.md": "agent-instructions",
  "claude.md": "agent-instructions",
  "gemini.md": "agent-instructions",
  "copilot-instructions.md": "agent-instructions",
  ".cursorrules": "agent-instructions",
  ".windsurfrules": "agent-instructions",
  ".clinerules": "agent-instructions",
  "skill.md": "agent-instructions",
  "changelog.md": "changelog",
  "history.md": "changelog",
  "releases.md": "changelog",
  "contributing.md": "guide",
};

/** Words in a file's base name and the kind they suggest. */
const NAME_WORDS: Record<string, DocKind> = {
  readme: "readme",
  spec: "spec",
  specs: "spec",
  specification: "spec",
  requirements: "spec",
  prd: "spec",
  vision: "spec",
  product: "spec",
  plan: "plan",
  plans: "plan",
  tasks: "plan",
  todo: "plan",
  backlog: "plan",
  rfc: "plan",
  proposal: "plan",
  roadmap: "roadmap",
  milestones: "roadmap",
  timeline: "roadmap",
  architecture: "architecture",
  arch: "architecture",
  "system-design": "architecture",
  "design-system": "design-system",
  "design-tokens": "design-system",
  styleguide: "design-system",
  "style-guide": "design-system",
  tokens: "design-system",
  brand: "design-system",
  progress: "progress",
  status: "progress",
  worklog: "progress",
  devlog: "progress",
  journal: "progress",
  standup: "progress",
  adr: "adr",
  decisions: "adr",
  changelog: "changelog",
  guide: "guide",
  "getting-started": "guide",
  setup: "guide",
  install: "guide",
  usage: "guide",
  tutorial: "guide",
  "how-to": "guide",
  faq: "guide",
};

/** Folder names and the kind they suggest for files inside them. */
const DIR_WORDS: Record<string, DocKind> = {
  specs: "spec",
  spec: "spec",
  requirements: "spec",
  prds: "spec",
  plans: "plan",
  rfcs: "plan",
  proposals: "plan",
  adr: "adr",
  adrs: "adr",
  decisions: "adr",
  "decision-records": "adr",
  architecture: "architecture",
  "design-system": "design-system",
  guides: "guide",
  tutorials: "guide",
  changelog: "changelog",
  changelogs: "changelog",
  releases: "changelog",
};

const norm = (s: string) => s.toLowerCase().trim();

function allSections(sections: Section[]): Section[] {
  return sections.flatMap((s) => [s, ...allSections(s.children)]);
}

const any = (headings: string[], re: RegExp) => headings.filter((h) => re.test(h));

class Scores {
  private readonly scores = new Map<DocKind, { score: number; reasons: string[] }>();
  add(kind: DocKind, points: number, reason: string) {
    const entry = this.scores.get(kind) ?? { score: 0, reasons: [] };
    entry.score += points;
    entry.reasons.push(reason);
    this.scores.set(kind, entry);
  }
  ranked() {
    return [...this.scores.entries()].sort((a, b) => b[1].score - a[1].score);
  }
}

/**
 * Classify a parsed doc by kind using deterministic signals: path, front matter,
 * heading vocabulary and content shape. No LLM involved.
 *
 * `content` is optional and only used for a few cheap text checks (hex colors).
 */
export function classifyDoc(doc: ParsedDoc, content = ""): Classification {
  const fm = doc.frontmatter ?? {};
  const fmForma =
    fm.forma && typeof fm.forma === "object" ? (fm.forma as Record<string, unknown>) : {};
  for (const [key, value] of [
    ["forma.kind", fmForma.kind],
    ["kind", fm.kind],
    ["type", fm.type],
  ] as const) {
    if (isKind(value)) {
      return { kind: value, confidence: 1, reasons: [`front matter ${key}: ${value}`] };
    }
  }

  const s = new Scores();
  const filePath = doc.path;
  const segments = filePath.split("/").map(norm);
  const base = segments[segments.length - 1] ?? "";
  const dirs = segments.slice(0, -1);
  // A status at the end of a file name ("001-account-in-progress.md") is not what the doc is.
  const stem = base
    .replace(/\.(md|mdx|markdown|mdc)$/, "")
    .replace(/[-_.](in[-_]progress|not[-_]yet|done|draft|wip|todo)$/, "");

  // spec-kit's own tooling (commands, templates, its extensions' changelogs) describes the
  // tool, not the project, whatever its file name or headings say.
  if (dirs.includes(".specify"))
    return {
      kind: "agent-instructions",
      confidence: 0.9,
      reasons: ["spec-kit tooling in .specify/"],
    };

  // Path signals
  const exact = EXACT_FILES[base];
  if (exact) s.add(exact, 10, `file name ${base}`);
  if (dirs.includes(".cursor") && dirs.includes("rules"))
    s.add("agent-instructions", 10, "in .cursor/rules");
  if (dirs.includes(".github") && /\.instructions\.md$/.test(base))
    s.add("agent-instructions", 10, "github instructions file");
  if (dirs.includes(".claude")) s.add("agent-instructions", 8, "in .claude/");

  // Kiro-style spec folders: .kiro/specs/<feature>/{requirements,design,tasks}.md
  if (dirs.includes(".kiro")) {
    if (stem === "requirements") s.add("spec", 8, "kiro requirements file");
    if (stem === "design") s.add("architecture", 8, "kiro design file");
    if (stem === "tasks") s.add("plan", 8, "kiro tasks file");
  } else {
    // spec-kit style: specs/<feature>/{spec,plan,tasks}.md
    const folder = featureFolder(filePath);
    if (folder?.role === "spec") s.add("spec", 8, "spec file in a feature folder");
    if (folder?.role === "tasks" || folder?.role === "plan")
      s.add("plan", 8, `${folder.role} file in a feature folder`);
  }

  const words = new Set([stem, ...stem.split(/[\s_.-]+/)]);
  // Multi-word names like design-system should win over their parts.
  const stemDashed = stem.replace(/[\s_.]+/g, "-");
  words.add(stemDashed);
  for (const w of words) {
    const kind = NAME_WORDS[w];
    if (kind) s.add(kind, w === stemDashed ? 6 : 4, `file name contains "${w}"`);
  }

  for (const d of dirs) {
    const kind = DIR_WORDS[d];
    if (kind) s.add(kind, 3, `in ${d}/ folder`);
  }

  // Content signals
  const headings = allSections(doc.sections).map((x) => norm(x.heading));
  const title = norm(doc.title);

  const adrHeads = any(
    headings,
    /^(context|decision|consequences|status|considered options|decision outcome)\b/,
  );
  if (adrHeads.length >= 2)
    s.add("adr", 2 + adrHeads.length, `ADR headings: ${adrHeads.join(", ")}`);
  if (/^adr[\s-]*\d+/.test(title)) s.add("adr", 4, "ADR-style title");
  // Numbering alone ("032. Group", 032-group.md) is common for many kinds of doc: it only
  // points to an ADR next to ADR content or in an ADR folder.
  const adrContext = adrHeads.length > 0 || dirs.some((d) => /^(adrs?|decisions?)$/.test(d));
  if (adrContext && /^\d{3,4}[-_]/.test(stem)) s.add("adr", 2, "numbered file name");
  if (adrContext && /^\d{3,4}[:.]/.test(title)) s.add("adr", 4, "ADR-style title");
  const decisionLog = any(headings, /^\d{3,4}[:.\s-]/);
  if (decisionLog.length >= 2) s.add("adr", 3, `${decisionLog.length} numbered entries`);

  const specHeads = any(
    headings,
    /\b(requirements?|user stories|acceptance criteria|goals|non-goals|scope|features?|use cases|problem)\b/,
  );
  if (specHeads.length)
    s.add(
      "spec",
      Math.min(5, 1 + specHeads.length),
      `spec headings: ${specHeads.slice(0, 3).join(", ")}`,
    );

  const milestoneHeads = any(
    headings,
    /^(v\d+(\.\d+)*|phase \d+|milestone|q[1-4]\b|now\b|next\b|later\b|mvp\b|alpha\b|beta\b|ga\b)/,
  );
  if (milestoneHeads.length >= 2)
    s.add(
      "roadmap",
      2 + milestoneHeads.length,
      `milestone headings: ${milestoneHeads.slice(0, 3).join(", ")}`,
    );

  const datedHeads = any(headings, /^\[?\d{4}-\d{2}-\d{2}\]?/);
  const versionHeads = any(headings, /^\[?v?\d+\.\d+(\.\d+)?\]?(\s|$|\s-)/);
  if (datedHeads.length >= 1)
    s.add("progress", 2 + datedHeads.length, `${datedHeads.length} dated heading(s)`);
  if (versionHeads.length >= 2 && /unreleased|added|fixed|changed/.test(headings.join(" ")))
    s.add("changelog", 5, "keep-a-changelog headings");

  const archHeads = any(
    headings,
    /\b(architecture|components?|services?|data flow|data model|infrastructure|deployment|system overview|modules?)\b/,
  );
  const diagrams = doc.codeBlocks.filter((c) =>
    ["mermaid", "plantuml", "d2", "dot"].includes(c.lang ?? ""),
  );
  if (archHeads.length)
    s.add(
      "architecture",
      Math.min(4, 1 + archHeads.length),
      `architecture headings: ${archHeads.slice(0, 3).join(", ")}`,
    );
  if (diagrams.length) s.add("architecture", 2, `${diagrams.length} diagram block(s)`);

  const designHeads = any(
    headings,
    /\b(tokens?|colou?rs?|typography|spacing|palette|iconography|elevation|radius)\b/,
  );
  if (designHeads.length)
    s.add(
      "design-system",
      1 + designHeads.length * 2,
      `design headings: ${designHeads.slice(0, 3).join(", ")}`,
    );
  const hexColors = content.match(/#[0-9a-f]{6}\b/gi)?.length ?? 0;
  if (hexColors >= 3) s.add("design-system", 2, `${hexColors} hex colors`);

  const taskCount = doc.tasks.length;
  if (taskCount >= 3) {
    s.add("plan", 2, `${taskCount} tasks`);
    if (milestoneHeads.length) s.add("roadmap", 2, "tasks grouped by milestone");
  }

  const guideHeads = any(
    headings,
    /\b(install(ation)?|getting started|quick ?start|usage|setup|how to|troubleshooting)\b/,
  );
  if (guideHeads.length)
    s.add("guide", 1 + guideHeads.length, `guide headings: ${guideHeads.slice(0, 3).join(", ")}`);

  const ranked = s.ranked();
  const [best, second] = ranked;
  if (!best || best[1].score < 3) {
    return { kind: "other", confidence: 0, reasons: best ? best[1].reasons : ["no signals"] };
  }
  const [kind, { score, reasons }] = best;
  const margin = score - (second?.[1].score ?? 0);
  const confidence = Math.round(Math.min(1, (score / 10) * 0.6 + (margin / 10) * 0.4) * 100) / 100;
  return { kind, confidence, reasons };
}

export const DOC_KIND_LABELS: Record<DocKind, string> = {
  readme: "readme",
  spec: "spec",
  plan: "plan",
  roadmap: "roadmap",
  architecture: "architecture",
  "design-system": "design system",
  progress: "progress",
  adr: "decision",
  "agent-instructions": "agent instructions",
  changelog: "changelog",
  guide: "guide",
  other: "other",
};
