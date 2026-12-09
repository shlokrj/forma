import { styleText } from "node:util";
import { DOC_KIND_LABELS } from "./classify/classify.js";
import type { Section } from "./parse/types.js";
import type { AskResult } from "./query/index.js";
import type { ScanResult } from "./scan.js";

type Style = Parameters<typeof styleText>[0];

export interface FormatOptions {
  color?: boolean;
  /** Most discrepancies to list. Default 20. */
  maxAlerts?: number;
  /** Deepest heading level to show in outlines. Default 3. */
  maxDepth?: number;
}

/** Findings that need someone to look: the docs and the code (or two docs) disagree. */
const ALERTS = new Set(["contradicted", "missing", "stale"]);

const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** Human-readable dump of a scan. */
export function formatScan(result: ScanResult, options: FormatOptions = {}): string {
  const color = options.color ?? false;
  const maxDepth = options.maxDepth ?? 3;
  const s = (style: Style, text: string) => (color ? styleText(style, text) : text);
  const out: string[] = [];

  const src = result.source;
  const where =
    src.type === "github"
      ? `${src.url}${src.ref ? `#${src.ref}` : ""}${src.commit ? ` @ ${src.commit.slice(0, 7)}` : ""}`
      : src.root;
  const totalLines = result.docs.reduce((n, d) => n + d.lineCount, 0);
  const kindCounts = new Map<string, number>();
  for (const d of result.docs) {
    const label = DOC_KIND_LABELS[d.classification.kind];
    kindCounts.set(label, (kindCounts.get(label) ?? 0) + 1);
  }
  const kinds = [...kindCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${n} ${k}`)
    .join(", ");
  out.push(
    `${s("bold", "forma")} ${s("dim", "·")} ${where}`,
    s("dim", `${plural(result.docs.length, "doc")}, ${plural(totalLines, "line")}`),
    ...(kinds ? [s("dim", kinds)] : []),
    "",
  );

  const outline = (sections: Section[], indent: number) => {
    for (const sec of sections) {
      if (sec.depth > maxDepth) continue;
      out.push(
        `${"  ".repeat(indent)}${s("dim", "#".repeat(sec.depth))} ${sec.heading} ${s(
          "dim",
          `L${sec.anchor.startLine}–${sec.anchor.endLine}`,
        )}`,
      );
      outline(sec.children, indent + 1);
    }
  };

  for (const doc of result.docs) {
    const done = doc.tasks.filter((t) => t.checked).length;
    const stats = [
      plural(doc.lineCount, "line"),
      plural(doc.links.length, "link"),
      doc.tasks.length ? `tasks ${done}/${doc.tasks.length}` : null,
      doc.codeBlocks.length ? plural(doc.codeBlocks.length, "code block") : null,
      doc.tables.length ? plural(doc.tables.length, "table") : null,
    ].filter(Boolean);
    out.push(
      `${s(["bold", "cyan"], doc.path)}  ${s("magenta", `[${DOC_KIND_LABELS[doc.classification.kind]}]`)}  ${doc.title}`,
    );
    out.push(`  ${s("dim", stats.join(" · "))}`);
    if (doc.frontmatter)
      out.push(`  ${s("dim", `front matter: ${Object.keys(doc.frontmatter).join(", ")}`)}`);
    if (doc.frontmatterError)
      out.push(`  ${s("yellow", `front matter error: ${doc.frontmatterError.split("\n")[0]}`)}`);
    outline(doc.sections, 1);
    out.push("");
  }

  const { graph } = result;
  const docLinks = graph.edges.filter(
    (e) => graph.nodes.find((n) => n.id === e.target)?.type === "doc",
  ).length;
  out.push(
    `${s("bold", "doc graph")}  ${s(
      "dim",
      `${plural(docLinks, "connection")} between docs · ${plural(graph.orphans.length, "unlinked doc")}`,
    )}`,
  );
  if (graph.orphans.length) out.push(s("dim", `  unlinked: ${graph.orphans.join(", ")}`));
  out.push("");

  const { model } = result;
  const count = (type: string) => model.entities.filter((e) => e.type === type).length;
  const parts = (
    [
      ["feature", "feature"],
      ["requirement", "requirement"],
      ["component", "component"],
      ["ui-component", "design component"],
      ["decision", "decision"],
      ["milestone", "milestone"],
      ["task", "task"],
      ["event", "progress entry"],
    ] as const
  )
    .map(([type, word]) => [count(type), word] as const)
    .filter(([n]) => n > 0)
    .map(([n, word]) =>
      word === "progress entry" && n !== 1 ? `${n} progress entries` : plural(n, word),
    );
  if (model.tokens.length) parts.push(plural(model.tokens.length, "design token"));
  out.push(`${s("bold", "project model")}  ${s("dim", parts.join(" · ") || "nothing found yet")}`);
  const features = model.entities.filter((e) => e.type === "feature");
  const width = Math.max(0, ...features.map((f) => f.name.length));
  for (const f of features) {
    const docs = [...new Set(f.sources.map((x) => x.anchor.path))];
    const progress = f.progress ? `${f.progress.done}/${f.progress.total}` : "";
    const unsure = f.confidence < 0.6 ? s("yellow", " (possible feature)") : "";
    out.push(
      `  ${f.name.padEnd(width)}  ${s("dim", f.status.padEnd(11))} ${progress.padEnd(5)} ${s("dim", docs.join(", "))}${unsure}`,
    );
  }
  out.push("");

  const { code } = result;
  if (code.files.length) {
    const langs = new Map<string, number>();
    for (const f of code.files) langs.set(f.lang, (langs.get(f.lang) ?? 0) + 1);
    const top = [...langs.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([lang, n]) => `${n} ${lang}`)
      .join(", ");
    const parts = [
      plural(code.symbols.length, "symbol"),
      plural(code.routes.length, "route"),
      plural(code.config.length, "config value"),
    ];
    out.push(
      `${s("bold", "code")}  ${s("dim", `${plural(code.files.length, "source file")} (${top}) · ${parts.join(" · ")}`)}`,
      "",
    );
  }

  const { findings } = result.verification;
  if (findings.length) {
    const count = (status: string) => findings.filter((f) => f.status === status).length;
    const alerts = findings.filter((f) => ALERTS.has(f.status));
    const parts = [
      count("verified") && `${count("verified")} verified`,
      count("partial") && `${count("partial")} partly found`,
      alerts.length === 1 ? "1 discrepancy" : `${alerts.length || "no"} discrepancies`,
    ].filter(Boolean);
    out.push(`${s("bold", "verification")}  ${s("dim", parts.join(" · "))}`);
    const shown = alerts.slice(0, options.maxAlerts ?? 20);
    for (const f of shown) out.push(`  ${s("yellow", f.status.padEnd(12))} ${f.message}`);
    if (alerts.length > shown.length) {
      out.push(s("dim", `  and ${alerts.length - shown.length} more (--json lists them all)`));
    }
    out.push("");
  }

  if (result.brokenLinks.length) {
    out.push(s(["bold", "yellow"], `${plural(result.brokenLinks.length, "broken internal link")}`));
    for (const { from, link } of result.brokenLinks) {
      out.push(`  ${from}:${link.anchor.startLine}  ${s("dim", "→")} ${link.url}`);
    }
    out.push("");
  }

  if (result.skipped.length) {
    out.push(s("dim", `skipped ${plural(result.skipped.length, "file")}:`));
    for (const sk of result.skipped) out.push(s("dim", `  ${sk.path} (${sk.reason})`));
    out.push("");
  }

  return out.join("\n");
}

const clipLine = (text: string, max: number) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** An answer to a question, with each item's reason and where it comes from. */
export function formatAnswer(
  result: AskResult,
  options: { color?: boolean; maxItems?: number } = {},
): string {
  const s = (style: Style, text: string) => (options.color ? styleText(style, text) : text);
  const max = options.maxItems ?? 10;
  const out: string[] = [s("bold", result.question), ""];
  if ("error" in result) {
    out.push(result.error, "", "Questions these docs can answer:");
    for (const q of result.suggestions) out.push(`  ${q}`);
    return out.join("\n") + "\n";
  }
  out.push(s("dim", `read as: ${result.understood}`), "", result.summary);
  for (const g of result.groups) {
    out.push("", s("bold", `${g.title} (${g.total.toLocaleString("en-US")})`));
    for (const item of g.items.slice(0, max)) {
      out.push(`  ${clipLine(item.label, 90)}  ${s("dim", clipLine(item.why, 160))}`);
      const cites = item.cite.slice(0, 3).map((a) => `${a.path}:${a.startLine}`);
      if (cites.length) out.push(`    ${s("cyan", cites.join(", "))}`);
    }
    const more = g.total - Math.min(max, g.items.length);
    if (more > 0) out.push(s("dim", `  … and ${more.toLocaleString("en-US")} more`));
  }
  return out.join("\n") + "\n";
}
