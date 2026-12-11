import type { ScanPayload } from "./api";

type Doc = ScanPayload["docs"][number];
type Section = Doc["sections"][number];

/** A doc the search found, and the line to open it at when the words are inside it. */
export interface DocHit {
  path: string;
  line: number | null;
  where: "title" | "heading" | "text";
}

const RANK = { title: 0, heading: 1, text: 2 } as const;

function headings(sections: Section[]): Section[] {
  return sections.flatMap((s) => [s, ...headings(s.children)]);
}

/**
 * Docs whose title or path, headings or text contain the query, in that order: a doc named for
 * what you typed comes before one that only says it. A doc found inside opens at the first line
 * that has it.
 */
export function searchDocs(docs: readonly Doc[], query: string): DocHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const has = (text: string) => text.toLowerCase().includes(q);
  const hits: DocHit[] = [];
  for (const d of docs) {
    if (has(d.title) || has(d.path)) {
      hits.push({ path: d.path, line: null, where: "title" });
      continue;
    }
    const heading = headings(d.sections).find((s) => has(s.heading));
    if (heading) {
      hits.push({ path: d.path, line: heading.anchor.startLine, where: "heading" });
      continue;
    }
    const lines = [
      ...d.paragraphs.filter((p) => has(p.text)).map((p) => p.anchor.startLine),
      ...d.listItems.filter((i) => has(i.text)).map((i) => i.anchor.startLine),
    ];
    if (lines.length) hits.push({ path: d.path, line: Math.min(...lines), where: "text" });
  }
  // Stable: within a rank, docs keep the order they came in.
  return hits.sort((a, b) => RANK[a.where] - RANK[b.where]);
}
