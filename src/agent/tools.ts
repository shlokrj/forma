/**
 * What the agent can do: read-only looks at one scanned project. Every result cites `path:line`, so
 * the answer can too. Nothing here reaches the network or anything outside what the scan saw.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { EntityType, WorkStatus } from "../model/types.js";
import {
  about,
  findMentions,
  gaps,
  impact,
  list,
  type Answer,
  type QueryContext,
  type Target,
} from "../query/index.js";
import type { ScanResult } from "../scan.js";
import type { ToolSpec } from "./provider.js";
import type { History } from "../ingest/history.js";

export interface ToolContext {
  scan: ScanResult;
  cx: QueryContext;
  /** The project's commits and who made them (decision 035), when it has a history. */
  history?: () => Promise<History | null>;
}

/** Results are cut to this many characters, to keep the conversation small for free tiers. */
const MAX_RESULT = 5000;
const MAX_LINES = 220;

const ENTITY_TYPES: EntityType[] = [
  "feature",
  "requirement",
  "component",
  "ui-component",
  "decision",
  "milestone",
  "task",
  "event",
];
const STATUSES: WorkStatus[] = ["open", "planned", "in-progress", "done"];

const fn = (
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = [],
): ToolSpec => ({
  type: "function",
  function: {
    name,
    description,
    parameters: { type: "object", properties, required, additionalProperties: false },
  },
});

const str = (description: string) => ({ type: "string", description });
const int = (description: string) => ({ type: "integer", description });

export const TOOL_SPECS: ToolSpec[] = [
  fn(
    "search",
    "Find where the docs (and file names in the code) mention some words. Returns matching lines as path:line, and entities whose names match. Start here when unsure where something is described.",
    { query: str("A few words to look for, e.g. 'session expiry' or 'retry'.") },
    ["query"],
  ),
  fn(
    "read_doc",
    "Read a Markdown doc, with line numbers. Read the lines around a search hit rather than whole long docs.",
    {
      path: str("The doc's path, as listed in the overview or search results."),
      start_line: int("First line to read. Default 1."),
      end_line: int(`Last line to read. At most ${MAX_LINES} lines are returned at once.`),
    },
    ["path"],
  ),
  fn(
    "about",
    "Everything the project model knows about one thing (a feature, component, requirement, decision, milestone, doc or source file): where it is described, what it connects to, its status, and whether the code agrees.",
    { name: str("Its name as the docs use it, or a path.") },
    ["name"],
  ),
  fn(
    "impact",
    "What is affected if something changes: what uses it, the work that tracks it, and the docs and code to review.",
    { name: str("A component, feature, doc or source file.") },
    ["name"],
  ),
  fn(
    "open_work",
    "Requirements or tasks not built yet, according to the docs and the code. Optionally within one feature or milestone.",
    {
      scope: str("A feature or milestone name. Leave out for the whole project."),
      type: { type: "string", enum: ["requirement", "task"] },
    },
  ),
  fn(
    "list",
    "List entities of one type, optionally in a status.",
    {
      type: { type: "string", enum: ENTITY_TYPES },
      status: { type: "string", enum: STATUSES },
    },
    ["type"],
  ),
  fn(
    "checks",
    "Where the docs disagree with each other or with the code, and docs that name files that are not there.",
  ),
  fn(
    "read_code",
    "Read a source file of the project, with line numbers.",
    {
      path: str("The file's path from the repo root."),
      start_line: int("First line. Default 1."),
      end_line: int(`Last line. At most ${MAX_LINES} lines at once.`),
    },
    ["path"],
  ),
  fn(
    "history",
    "Who worked on the project, from its git commits. With nothing: everyone, their commits and the folders they changed most. With person: that person's commits and files. With path: who changed that file or folder. With words: commits whose message has them. Use for questions about people, authors, who did what, or when something changed.",
    {
      person: str("A name or GitHub username, or part of one, e.g. 'mihir'."),
      path: str("A file or folder, e.g. 'src/auth'."),
      words: str("Words in commit messages, e.g. 'login'."),
    },
  ),
  fn(
    "find_files",
    "List source files whose path contains some text, e.g. 'auth' or '.sql'.",
    { pattern: str("Text the path contains.") },
    ["pattern"],
  ),
];

/** A short label for the step, shown while the agent works: "Searched for session expiry". */
export function stepLabel(name: string, args: Record<string, unknown>): string {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : "");
  const lines = () =>
    typeof args.start_line === "number"
      ? ` lines ${args.start_line}–${typeof args.end_line === "number" ? args.end_line : "…"}`
      : "";
  switch (name) {
    case "search":
      return `Searched for “${s("query")}”`;
    case "read_doc":
      return `Read ${s("path")}${lines()}`;
    case "about":
      return `Looked up ${s("name")}`;
    case "impact":
      return `Traced what changing ${s("name")} affects`;
    case "open_work":
      return s("scope") ? `Checked what's left in ${s("scope")}` : "Checked what's left to build";
    case "list":
      return `Listed ${s("status") ? `${s("status")} ` : ""}${s("type")}s`;
    case "checks":
      return "Read the checks against the code";
    case "read_code":
      return `Read ${s("path")}${lines()}`;
    case "find_files":
      return `Looked for files matching “${s("pattern")}”`;
    case "history":
      return s("person")
        ? `Looked at ${s("person")}’s commits`
        : s("path")
          ? `Looked at who changed ${s("path")}`
          : s("words")
            ? `Looked for commits about “${s("words")}”`
            : "Looked at who worked on it";
    default:
      return name;
  }
}

/** Run one tool. Errors come back as text, so the model can try something else. */
export async function runTool(
  tc: ToolContext,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string).trim() : "");
  const n = (k: string) =>
    typeof args[k] === "number" ? Math.floor(args[k] as number) : undefined;
  let out: string;
  switch (name) {
    case "search":
      out = search(tc, s("query"));
      break;
    case "read_doc":
      out = readDoc(tc, s("path"), n("start_line"), n("end_line"));
      break;
    case "about":
    case "impact": {
      const target = resolve(tc, s("name"));
      if (!target) {
        out = `Nothing in the docs is called "${s("name")}". Try search.`;
        break;
      }
      out = formatAnswer(name === "about" ? about(tc.cx, target) : impact(tc.cx, target));
      break;
    }
    case "open_work": {
      const scopeName = s("scope");
      const scope = scopeName ? resolve(tc, scopeName) : null;
      if (scopeName && scope?.kind !== "entity") {
        out = `No feature or milestone is called "${scopeName}". Try list with type feature or milestone.`;
        break;
      }
      const type = s("type");
      out = formatAnswer(
        gaps(tc.cx, {
          ...(scope?.kind === "entity" ? { scope: scope.id } : {}),
          ...(type === "requirement" || type === "task" ? { type } : {}),
        }),
      );
      break;
    }
    case "list": {
      const type = s("type") as EntityType;
      if (!ENTITY_TYPES.includes(type)) {
        out = `Type must be one of ${ENTITY_TYPES.join(", ")}.`;
        break;
      }
      const status = s("status") as WorkStatus;
      out = formatAnswer(
        list(tc.cx, { type, ...(STATUSES.includes(status) ? { status: [status] } : {}) }),
      );
      break;
    }
    case "checks":
      out = checks(tc);
      break;
    case "read_code":
      out = await readCode(tc, s("path"), n("start_line"), n("end_line"));
      break;
    case "find_files": {
      const p = s("pattern").toLowerCase();
      const hits = p ? tc.scan.code.paths.filter((f) => f.toLowerCase().includes(p)) : [];
      out = hits.length
        ? `${hits.length} files${hits.length > 80 ? ", first 80" : ""}:\n${hits.slice(0, 80).join("\n")}`
        : `No file path contains "${p}".`;
      break;
    }
    case "history":
      out = historyTool((await tc.history?.()) ?? null, s("person"), s("path"), s("words"));
      break;
    default:
      out = `There is no tool called ${name}.`;
  }
  return out.length > MAX_RESULT ? `${out.slice(0, MAX_RESULT)}\n… (cut; ask for less)` : out;
}

function resolve(tc: ToolContext, name: string): Target | null {
  if (!name) return null;
  const byName = tc.cx.model.entities.find(
    (e) => e.name.toLowerCase() === name.toLowerCase() || e.id === name,
  );
  if (byName) return { kind: "entity", id: byName.id };
  return findMentions(tc.cx, name)[0]?.target ?? null;
}

const STOP = new Set(
  "a an and are as at be by do does for from how i in is it of on or the to what when where which who why with".split(
    " ",
  ),
);

function search(tc: ToolContext, query: string): string {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
  if (!words.length) return "Give a few words to search for.";
  const hits: { at: string; text: string; score: number }[] = [];
  for (const doc of tc.scan.docs) {
    const lines = (doc.content ?? "").split(/\r?\n/);
    lines.forEach((line, i) => {
      const low = line.toLowerCase();
      const found = words.filter((w) => low.includes(w)).length;
      if (!found) return;
      // Every word found counts most; headings a little more.
      const score = found / words.length + (/^#{1,6}\s/.test(line) ? 0.2 : 0);
      hits.push({ at: `${doc.path}:${i + 1}`, text: line.trim().slice(0, 200), score });
    });
  }
  hits.sort((a, b) => b.score - a.score);
  const entities = tc.cx.model.entities
    .filter((e) => words.some((w) => e.name.toLowerCase().includes(w)))
    .slice(0, 12)
    .map((e) => {
      const a = e.sources[0]?.anchor;
      return `- ${e.name} (${e.type}, ${e.status})${a ? ` [${a.path}:${a.startLine}]` : ""}`;
    });
  const files = tc.scan.code.paths
    .filter((f) => words.some((w) => f.toLowerCase().includes(w)))
    .slice(0, 12);
  const parts: string[] = [];
  if (entities.length) parts.push(`Entities:\n${entities.join("\n")}`);
  if (hits.length) {
    parts.push(
      `Doc lines (${hits.length} in all, best first):\n${hits
        .slice(0, 25)
        .map((h) => `${h.at}: ${h.text}`)
        .join("\n")}`,
    );
  }
  if (files.length) parts.push(`Source files:\n${files.join("\n")}`);
  return parts.length ? parts.join("\n\n") : `Nothing mentions "${query}".`;
}

function numbered(lines: string[], start: number, end: number): string {
  return lines
    .slice(start - 1, end)
    .map((l, i) => `${start + i}| ${l}`)
    .join("\n");
}

function range(total: number, start?: number, end?: number): [number, number] {
  const from = Math.max(1, Math.min(start ?? 1, total || 1));
  const to = Math.min(total, Math.max(from, end ?? from + MAX_LINES - 1), from + MAX_LINES - 1);
  return [from, to];
}

function readDoc(tc: ToolContext, p: string, start?: number, end?: number): string {
  const doc =
    tc.scan.docs.find((d) => d.path === p) ??
    tc.scan.docs.find((d) => d.path.endsWith(`/${p}`) || path.basename(d.path) === p);
  if (!doc) {
    return `No doc at ${p}. Docs: ${tc.scan.docs
      .map((d) => d.path)
      .slice(0, 40)
      .join(", ")}`;
  }
  const lines = (doc.content ?? "").split(/\r?\n/);
  const [from, to] = range(lines.length, start, end);
  const more = to < lines.length ? `\n… ${lines.length - to} more lines` : "";
  return `${doc.path} (${lines.length} lines), lines ${from}–${to}:\n${numbered(lines, from, to)}${more}`;
}

const MAX_CODE_BYTES = 512 * 1024;

async function readCode(tc: ToolContext, p: string, start?: number, end?: number): Promise<string> {
  const file = tc.scan.code.paths.includes(p)
    ? p
    : tc.scan.code.paths.find((f) => f.endsWith(`/${p}`));
  if (!file) return `No source file at ${p}. Try find_files.`;
  const abs = path.join(tc.scan.root, file);
  const st = await stat(abs).catch(() => null);
  if (!st) return `${file} is no longer on disk.`;
  if (st.size > MAX_CODE_BYTES) return `${file} is too large to read.`;
  const lines = (await readFile(abs, "utf8")).split(/\r?\n/);
  const [from, to] = range(lines.length, start, end);
  const more = to < lines.length ? `\n… ${lines.length - to} more lines` : "";
  return `${file} (${lines.length} lines), lines ${from}–${to}:\n${numbered(lines, from, to)}${more}`;
}

function checks(tc: ToolContext): string {
  const alerts = tc.scan.verification.findings.filter(
    (f) => f.status === "contradicted" || f.status === "missing" || f.status === "stale",
  );
  if (!alerts.length) {
    return `No disagreements found. ${tc.scan.verification.checked} doc statements were checked against the code.`;
  }
  return alerts
    .slice(0, 40)
    .map((f) => {
      const ev = f.evidence
        .slice(0, 3)
        .map((e) => `${e.label} [${e.anchor.path}:${e.anchor.startLine}]`)
        .join("; ");
      return `- ${f.status}: ${f.message} Doc says: "${f.claim.text.trim().slice(0, 160)}" [${f.claim.anchor.path}:${f.claim.anchor.startLine}]${ev ? `. Evidence: ${ev}` : ""}`;
    })
    .join("\n");
}

/** An answer from the query engine as compact text. */
export function formatAnswer(a: Answer): string {
  const out = [a.summary];
  for (const g of a.groups) {
    out.push(`\n${g.title} (${g.total}):`);
    for (const item of g.items.slice(0, 25)) {
      const tags = [item.type, item.status, item.check].filter(Boolean).join(", ");
      const cite = item.cite
        .slice(0, 2)
        .map((c) => `[${c.path}:${c.startLine}]`)
        .join(" ");
      out.push(`- ${item.label}${tags ? ` (${tags})` : ""}: ${item.why} ${cite}`.trimEnd());
    }
    if (g.total > 25) out.push(`… and ${g.total - 25} more`);
  }
  return out.join("\n");
}

/** What the model is told about the project before the question: its docs and main parts. */
export function overview(scan: ScanResult): string {
  const name =
    scan.source.type === "github" ? scan.source.repo : path.basename(scan.root) || scan.root;
  const docs = scan.docs
    .slice(0, 80)
    .map((d) => `- ${d.path} (${d.classification.kind}): ${d.title ?? ""}`.trimEnd());
  const byType = new Map<string, string[]>();
  for (const e of scan.model.entities) {
    byType.set(e.type, [...(byType.get(e.type) ?? []), e.name]);
  }
  const parts = (["feature", "component", "ui-component", "decision", "milestone"] as const)
    .filter((t) => byType.get(t)?.length)
    .map((t) => {
      const names = byType.get(t)!;
      return `- ${t}s (${names.length}): ${names.slice(0, 30).join(", ")}${names.length > 30 ? ", …" : ""}`;
    });
  const counts = [...byType].map(([t, names]) => `${names.length} ${t}s`).join(", ");
  return [
    `Project: ${name}`,
    `Docs (${scan.docs.length}):`,
    ...docs,
    scan.docs.length > 80 ? `… and ${scan.docs.length - 80} more docs` : "",
    `Model read from the docs: ${counts || "nothing yet"}.`,
    ...parts,
    `Source files: ${scan.code.paths.length}.`,
    scan.codeMap?.parts.length
      ? `Parts of the code: ${scan.codeMap.parts
          .map((p) => `${p.title ?? p.name} (${p.folder || "top level"})`)
          .join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The history tool: who did what, from the commits, in a few lines a model can cite. */
export function historyTool(
  h: History | null,
  person: string,
  where: string,
  words: string,
): string {
  if (!h || !h.commits.length) return "This project has no git history Forma could read.";
  const day = (iso: string) => iso.slice(0, 10);
  const who = (i: number) => {
    const p = h.people[i]!;
    return p.login && p.login.toLowerCase() !== p.name.toLowerCase()
      ? `${p.name} (@${p.login})`
      : p.name;
  };
  const span = h.more ? `the last ${h.commits.length} commits` : `all ${h.commits.length} commits`;
  const commitLine = (c: History["commits"][number]) =>
    `- [commit ${c.sha.slice(0, 7)}] ${day(c.at)} ${who(c.by)}: ${c.subject} (${c.files} files)`;
  /** Changes by one person, summed by folder ("src/auth"), most first. */
  const areas = (i: number, depth = 2) => {
    const sums = new Map<string, number>();
    for (const [f, list] of Object.entries(h.files)) {
      const n = list.find(([p]) => p === i)?.[1];
      if (!n) continue;
      const key =
        f
          .split("/")
          .slice(0, Math.min(depth, f.split("/").length - 1))
          .join("/") || f;
      sums.set(key, (sums.get(key) ?? 0) + n);
    }
    return [...sums].sort((a, b) => b[1] - a[1]);
  };

  if (person) {
    const q = person.toLowerCase().replace(/^@/, "");
    const found = h.people
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.name.toLowerCase().includes(q) || p.login?.toLowerCase().includes(q));
    if (!found.length) {
      return `Nobody called "${person}" made any of ${span}. The people who did: ${h.people
        .filter((p) => !p.bot)
        .map((p) => p.name + (p.login ? ` (@${p.login})` : ""))
        .join(", ")}. Their name in the commits may differ from the one in the docs.`;
    }
    return found
      .slice(0, 3)
      .map(({ p, i }) => {
        const mine = h.commits.filter((c) => c.by === i);
        const files = Object.entries(h.files)
          .map(([f, list]) => [f, list.find(([x]) => x === i)?.[1] ?? 0] as const)
          .filter(([, n]) => n > 0)
          .sort((a, b) => b[1] - a[1]);
        return [
          `${who(i)}: ${p.commits} of ${span} (${Math.round((p.commits / h.commits.length) * 100)}%, ranked ${
            h.people.filter((o) => o.commits > p.commits).length + 1
          } of ${h.people.length} by commits), from ${day(p.first)} to ${day(p.last)}.`,
          `Folders they changed most: ${
            areas(i)
              .slice(0, 6)
              .map(([a, n]) => `${a} (${n})`)
              .join(", ") || "none"
          }.`,
          `Files they changed most: ${
            files
              .slice(0, 12)
              .map(([f, n]) => `${f} (${n})`)
              .join(", ") || "none"
          }.`,
          "Their commits, newest first:",
          ...mine.slice(0, 25).map(commitLine),
          ...(mine.length > 25 ? [`… and ${mine.length - 25} more.`] : []),
        ].join("\n");
      })
      .join("\n\n");
  }

  if (where) {
    const base = where.replace(/^\/+|\/+$/g, "");
    const files = Object.keys(h.files).filter((f) => f === base || f.startsWith(`${base}/`));
    if (!files.length) return `No commit in ${span} changed ${where}. Try find_files for its path.`;
    const sums = new Map<number, number>();
    for (const f of files) for (const [p, n] of h.files[f]!) sums.set(p, (sums.get(p) ?? 0) + n);
    const total = [...sums.values()].reduce((a, b) => a + b, 0);
    return [
      `Who changed ${where} (${files.length} files), in ${span}, by changes to its files:`,
      ...[...sums]
        .sort((a, b) => b[1] - a[1])
        .map(([p, n]) => `- ${who(p)}: ${n} changes, ${Math.round((n / total) * 100)}%`),
    ].join("\n");
  }

  if (words) {
    const terms = words.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = h.commits.filter((c) => terms.every((t) => c.subject.toLowerCase().includes(t)));
    if (!hits.length) return `No commit message in ${span} has "${words}".`;
    return [`Commits about "${words}", newest first:`, ...hits.slice(0, 25).map(commitLine)].join(
      "\n",
    );
  }

  const ranked = h.people
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p.commits - a.p.commits || a.p.name.localeCompare(b.p.name));
  const all = h.commits.length;
  return [
    `${h.people.filter((p) => !p.bot).length} people made ${span}, from ${day(h.commits.at(-1)!.at)} to ${day(h.commits[0]!.at)}. Ranked by commits, most first:`,
    ...ranked.map(({ p, i }, n) => {
      const top = areas(i)
        .slice(0, 3)
        .map(([a]) => a)
        .join(", ");
      return `${n + 1}. ${who(i)}${p.bot ? " [a bot]" : ""}: ${p.commits} commits (${Math.round((p.commits / all) * 100)}%), last on ${day(p.last)}${top ? `, mostly in ${top}` : ""}`;
    }),
    "Newest commits:",
    ...h.commits.slice(0, 8).map(commitLine),
  ].join("\n");
}
