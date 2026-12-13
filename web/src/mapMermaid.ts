import type { Entity, ScanPayload } from "./api";
import type { ArchGraph } from "./archGraph";
import { SWATCHES, kindOfEntity } from "./kinds";
import { displayName } from "./model";

const label = (s: string) => s.replace(/"/g, "#quot;").replace(/[[\]{}<>]/g, " ");

/** Where a part lives on GitHub: its folder for the code, the line of the doc that names it. */
export function githubLink(e: Entity, source: ScanPayload["source"] | undefined): string | null {
  if (source?.type !== "github") return null;
  const ref = source.commit ?? source.ref ?? "HEAD";
  const base = `https://github.com/${source.owner}/${source.repo}`;
  const at = (p: string) => (source.subpath ? `${source.subpath}/${p}` : p);
  if (e.attrs.origin === "code") {
    if (e.attrs.kind === "service") return null;
    const folder = e.attrs.folder ?? "";
    const file = /\.\w+$/.test(folder) && !e.attrs.shallow;
    return `${base}/${file ? "blob" : "tree"}/${ref}/${at(folder)}`.replace(/\/$/, "");
  }
  const src = e.sources[0]?.anchor;
  return src ? `${base}/blob/${ref}/${at(src.path)}#L${src.startLine}` : null;
}

/**
 * The map as a Mermaid flowchart, to paste into a README or a doc: each part a box coloured by its
 * kind, each arrow as drawn, and on GitHub each box a link to its folder or doc line.
 */
export function toMermaid(graph: ArchGraph, source?: ScanPayload["source"]): string {
  const ids = new Map(graph.entities.map((e, i) => [e.id, `n${i}`]));
  const lines = ["flowchart LR"];
  const kinds = new Map<string, ReturnType<typeof kindOfEntity>>();
  for (const e of graph.entities) {
    const k = kindOfEntity(e);
    kinds.set(k.key, k);
    const shape = e.attrs.kind === "service" ? [`[("`, `")]`] : [`["`, `"]`];
    lines.push(
      `  ${ids.get(e.id)}${shape[0]}${label(displayName(e))}${shape[1]}:::${k.key.replace(/-/g, "_")}`,
    );
  }
  for (const r of graph.relations) {
    const a = ids.get(r.source);
    const b = ids.get(r.target);
    if (!a || !b) continue;
    lines.push(`  ${a} ${r.type === "depends_on" ? "-->" : "-.->"} ${b}`);
  }
  for (const e of graph.entities) {
    const href = githubLink(e, source);
    if (href) lines.push(`  click ${ids.get(e.id)} href "${href}" _blank`);
  }
  for (const k of kinds.values()) {
    const [light, deep] = SWATCHES[k.swatch];
    lines.push(`  classDef ${k.key.replace(/-/g, "_")} fill:${light},stroke:${deep},color:#1d1d1f`);
  }
  return `${lines.join("\n")}\n`;
}
