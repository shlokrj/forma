import type { Entity } from "./api";
import type { ModelIndex } from "./model";
import { architectureGraph } from "./archGraph";
import { isFromCode } from "./kinds";

/** Words too common in part names to say two parts are the same. */
const COMMON = new Set([
  "the",
  "and",
  "for",
  "src",
  "lib",
  "app",
  "main",
  "core",
  "common",
  "shared",
  "utils",
  "util",
  "other",
  "setup",
  "top",
  "level",
  "itself",
  "part",
  "parts",
  "module",
  "modules",
  "component",
  "components",
]);

/** Short names for the same thing. */
const SAME: Record<string, string> = { db: "database", auth: "authentication", ui: "interface" };

/** The start of each word, so "Ingestion" and `ingest` meet. */
function stems(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)) {
    const word = SAME[w] ?? w;
    if (word.length < 3 || COMMON.has(word)) continue;
    out.add(word.slice(0, 5));
  }
  return out;
}

const namesOf = (e: Entity) =>
  [e.name, ...e.aliases, isFromCode(e) ? (e.attrs.folder ?? "").split("/").slice(-2).join(" ") : ""]
    .join(" ")
    .replace(/\.\w+$/, "");

/** Every line the docs say about an entity, where a path to the code may be named. */
const textOf = (e: Entity) =>
  [...e.items.map((i) => i.text), ...e.facts.map((f) => f.value)].join(" ");

function score(code: Entity, doc: Entity): number {
  if (code.attrs.kind === "service") {
    // A service matches a doc part that names it: "Database" says little, "Postgres" a lot.
    return stems(doc.name).has(code.name.toLowerCase().slice(0, 5)) ? 2 : 0;
  }
  let n = 0;
  const a = stems(namesOf(code));
  for (const s of stems(namesOf(doc))) if (a.has(s)) n += 1;
  // A doc that names a file of the folder points at it outright.
  const folder = code.attrs.folder;
  if (folder && !code.attrs.shallow && folder.includes("/") && textOf(doc).includes(`${folder}/`))
    n += 1;
  return n;
}

/**
 * What a part of the architecture is called on the other side (decision 028): a code part's
 * components in the docs, or a doc component's parts in the code. Matched by name and by the
 * paths the docs mention; the closest, or the two closest when they tie.
 */
export function counterparts(e: Entity, other: ModelIndex): Entity[] {
  const candidates = architectureGraph(other).entities.filter(
    (x) => x.type === "component" || x.type === "ui-component",
  );
  const fromCode = isFromCode(e);
  const scored = candidates
    .map((x) => ({ x, n: fromCode ? score(e, x) : score(x, e) }))
    .filter((c) => c.n > 0)
    .sort((a, b) => b.n - a.n);
  const best = scored[0]?.n ?? 0;
  // Only the closest: a weaker match beside a strong one is noise.
  return scored
    .filter((c) => c.n === best)
    .slice(0, 2)
    .map((c) => c.x);
}
