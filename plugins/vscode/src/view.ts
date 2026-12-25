/**
 * What the extension shows, from Forma's answers: the status bar's count, the problems where the
 * docs and the code disagree, and the idea's page. Pure, so it is tested without an editor.
 * The shapes are Forma's tools' structured answers (src/idea/handoff.ts, src/idea/build.ts).
 */

export interface Brief {
  name: string | null;
  idea: string;
  summary: string;
  features: { name: string; what: string }[];
  parts: { name: string; what: string; uses: string[] }[];
  settled: { ask: string; answer: string }[];
  open: { ask: string; why: string; options: string[] }[];
  files: { path: string; why: string }[];
}

export interface DocsCheck {
  files: {
    path: string;
    state: "written" | "missing" | "off" | "elsewhere";
    note: string;
    at?: string;
  }[];
  more: string[];
  done: number;
  total: number;
}

export interface Drift {
  status: "contradicted" | "missing" | "stale";
  message: string;
  doc: { text: string; at: string };
  found: { label: string; at: string }[];
}

/** A place as Forma gives it, `path:line`, with the line counted from 1. */
export function placeOf(at: string): { path: string; line: number } | null {
  const m = at.match(/^(.*):(\d+)$/);
  return m ? { path: m[1]!, line: Number(m[2]) } : null;
}

/** One problem to show, in a file, at a line counted from 0 as editors do. */
export interface Problem {
  line: number;
  message: string;
  related: { path: string; line: number; message: string }[];
}

/** The disagreements as problems, by the doc they are in, at the doc's line. */
export function problemsOf(drift: Drift[]): Map<string, Problem[]> {
  const byFile = new Map<string, Problem[]>();
  for (const d of drift) {
    const doc = placeOf(d.doc.at);
    if (!doc) continue;
    const related = d.found.flatMap((f) => {
      const p = placeOf(f.at);
      return p ? [{ path: p.path, line: p.line - 1, message: f.label }] : [];
    });
    const list = byFile.get(doc.path) ?? [];
    list.push({ line: Math.max(0, doc.line - 1), message: d.message, related });
    byFile.set(doc.path, list);
  }
  return byFile;
}

/** The status bar: how many of the docs the idea asked for are written as asked. */
export function statusOf(check: DocsCheck | null): { text: string; tooltip: string } | null {
  if (!check || !check.total) return null;
  const left = check.files.filter((f) => f.state !== "written");
  return {
    text: `$(${check.done === check.total ? "check" : "file-text"}) ${check.done} of ${check.total} docs`,
    tooltip: left.length
      ? `Forma: ${left.map((f) => `${f.path} (${f.state === "missing" ? "not yet" : "not as asked"})`).join(", ")}`
      : "Forma: every doc the idea asked for is written",
  };
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const STATE: Record<DocsCheck["files"][number]["state"], string> = {
  written: "Written",
  elsewhere: "Written elsewhere",
  off: "Not as asked",
  missing: "Not yet",
};

/**
 * The idea's page, beside the files: what it is, its parts and what uses what, what it does, what
 * is open, and each doc with where it stands. No scripts: links to docs are `command:` links.
 */
export function pageOf(brief: Brief, check: DocsCheck | null, cspSource: string): string {
  const state = new Map(check?.files.map((f) => [f.path, f]));
  const open = (path: string) =>
    `command:forma.openDoc?${encodeURIComponent(JSON.stringify([path]))}`;
  const usedBy = (name: string) => brief.parts.filter((p) => p.uses.includes(name));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(brief.name ?? "The idea")}</title>
<style>
  body { font: 13px/1.5 var(--vscode-font-family); color: var(--vscode-foreground); padding: 8px 20px 32px; max-width: 760px; }
  h1 { font-size: 22px; font-weight: 600; margin: 12px 0 4px; }
  h2 { font-size: 13px; font-weight: 600; margin: 24px 0 8px; }
  p { margin: 0 0 8px; }
  .muted { color: var(--vscode-descriptionForeground); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 6px 0; border-top: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,.2)); }
  li:first-child { border-top: 0; }
  .parts { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; }
  .part { border: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,.35)); border-radius: 10px; padding: 10px 12px; }
  .part strong { display: block; }
  .file { display: flex; gap: 12px; align-items: baseline; }
  .file a { font-family: var(--vscode-editor-font-family); flex: none; }
  .file .why { flex: 1; }
  .state { flex: none; color: var(--vscode-descriptionForeground); }
  .state.written, .state.elsewhere { color: var(--vscode-testing-iconPassed, #3c9d5a); }
  .state.off { color: var(--vscode-editorWarning-foreground, #b8860b); }
  .note { color: var(--vscode-editorWarning-foreground, #b8860b); margin-top: 2px; }
  .ask strong { display: block; font-weight: 500; }
</style>
</head>
<body>
<h1>${esc(brief.name ?? "Your idea")}</h1>
<p class="muted">${esc(brief.summary)}</p>
${check ? `<p>${check.done} of ${check.total} docs written as asked.</p>` : ""}

<h2>What it's made of</h2>
<div class="parts">
${brief.parts
  .map(
    (p) =>
      `<div class="part"><strong>${esc(p.name)}</strong><span class="muted">${esc(p.what)}</span>${
        p.uses.length ? `<div class="muted">Uses ${esc(p.uses.join(", "))}</div>` : ""
      }${
        usedBy(p.name).length
          ? `<div class="muted">Used by ${esc(
              usedBy(p.name)
                .map((u) => u.name)
                .join(", "),
            )}</div>`
          : ""
      }</div>`,
  )
  .join("\n")}
</div>

<h2>What it does</h2>
${brief.features.length ? "" : `<p class="muted">Nothing yet: the idea names no features.</p>`}
<ul>
${brief.features.map((f) => `<li><strong>${esc(f.name)}</strong>${f.what ? ` <span class="muted">${esc(f.what)}</span>` : ""}</li>`).join("\n")}
</ul>

<h2>The docs to write</h2>
<ul>
${brief.files
  .map((f) => {
    const s = state.get(f.path);
    const where = s?.at ?? f.path;
    return `<li><div class="file"><a href="${open(where)}">${esc(f.path)}</a><span class="why muted">${esc(f.why)}</span>${
      s ? `<span class="state ${s.state}">${STATE[s.state]}</span>` : ""
    }</div>${s?.state === "off" ? `<div class="note">${esc(s.note)}</div>` : ""}</li>`;
  })
  .join("\n")}
</ul>

${
  brief.open.length
    ? `<h2>Still open</h2>
<p class="muted">Your agent asks you these. Answers are kept in .forma/idea.json.</p>
<ul>
${brief.open.map((q) => `<li class="ask"><strong>${esc(q.ask)}</strong><span class="muted">${esc(q.why)}</span></li>`).join("\n")}
</ul>`
    : ""
}
${
  brief.settled.length
    ? `<h2>Settled</h2>
<ul>
${brief.settled.map((a) => `<li class="ask"><strong>${esc(a.ask)}</strong>${esc(a.answer)}</li>`).join("\n")}
</ul>`
    : ""
}
</body>
</html>`;
}
