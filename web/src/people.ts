import { createContext, useContext, useEffect, useState } from "react";
import { fetchHistory, type History, type Person, type ScanPayload } from "./api";
import type { Entity } from "./api";
import { counterparts } from "./counterpart";
import type { ModelIndex } from "./model";

/**
 * Who did what (decision 035): the open project's history, asked for once per version of it,
 * and who changed a given set of files. Shown only in a group project: a repo one person made
 * says nothing new by naming them everywhere.
 */
const cache = new Map<string, Promise<History | null>>();

/** Undefined while it is asked for; null when the project has no history to read. */
export function useHistoryOf(scan: ScanPayload | null): History | null | undefined {
  const key = scan ? JSON.stringify(scan.source) : "";
  const [got, setGot] = useState<{ key: string; history: History | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    if (!cache.has(key)) {
      cache.set(
        key,
        fetchHistory().catch(() => {
          cache.delete(key);
          return null;
        }),
      );
    }
    void cache.get(key)!.then((history) => live && setGot({ key, history }));
    return () => {
      live = false;
    };
  }, [key]);
  return got?.key === key ? got.history : undefined;
}

export const HistoryContext = createContext<{
  history: History | null | undefined;
  scan: ScanPayload | null;
}>({
  history: null,
  scan: null,
});
export const useProjectHistory = () => useContext(HistoryContext);

/** People who made enough of it to count: not bots, not someone who fixed one typo. */
export function workers(h: History): number[] {
  const total = h.people.reduce((n, p) => n + (p.bot ? 0 : p.commits), 0);
  const floor = Math.max(2, Math.ceil(total * 0.05));
  return h.people.flatMap((p, i) => (!p.bot && p.commits >= floor ? [i] : []));
}

/** More than one person made it. */
export const isGroup = (h: History | null | undefined): h is History =>
  !!h && workers(h).length > 1;

export interface Share {
  index: number;
  person: Person;
  /** Changes to the files, and the share of all of them. */
  changes: number;
  share: number;
}

/** Who changed these files, most first, bots left out. */
export function whoChanged(h: History, files: Iterable<string>): Share[] {
  const sums = new Map<number, number>();
  for (const f of files) {
    for (const [p, n] of h.files[f] ?? []) {
      if (!h.people[p]?.bot) sums.set(p, (sums.get(p) ?? 0) + n);
    }
  }
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  return [...sums]
    .map(([index, changes]) => ({
      index,
      person: h.people[index]!,
      changes,
      share: changes / total,
    }))
    .sort((a, b) => b.changes - a.changes);
}

/** The files a part read from the code is made of. */
export function filesOfPart(scan: ScanPayload, e: Entity): string[] {
  if (!e.id.startsWith("code:")) return [];
  return scan.codeMap.parts.find((p) => p.id === e.id)?.files ?? [];
}

/** The docs an entity comes from. */
export const docsOf = (e: Entity): string[] => [...new Set(e.sources.map((s) => s.anchor.path))];

/** "@login" when known, else the name. */
export const handle = (p: Person) => (p.login ? `@${p.login}` : p.name);

/** A link to their GitHub profile, when the username is known. */
export const profile = (p: Person) => (p.login ? `https://github.com/${p.login}` : undefined);

/**
 * The files that stand for an entity, and what they are, in words: a code part's own files; for
 * anything from the docs, the docs it comes from and the code of the parts that match it and
 * `also` (a feature's components, say).
 */
export function filesFor(
  scan: ScanPayload,
  e: Entity,
  codeIx: ModelIndex | null,
  also: Entity[] = [],
): { files: string[]; from: string } {
  if (e.id.startsWith("code:")) {
    const files = filesOfPart(scan, e);
    return {
      files,
      from: `Counted from the changes to its ${files.length === 1 ? "file" : `${files.length} files`}.`,
    };
  }
  const docs = docsOf(e);
  const parts = codeIx
    ? [
        ...new Map(
          [e, ...also].flatMap((x) => counterparts(x, codeIx)).map((p) => [p.id, p]),
        ).values(),
      ]
    : [];
  const files = [...docs, ...parts.flatMap((p) => filesOfPart(scan, p))];
  const docWords = docs.length === 1 ? docs[0]!.split("/").pop()! : `${docs.length} docs`;
  const code = parts.map((p) => p.name);
  return {
    files,
    from: `Counted from the changes to ${docWords}${code.length ? ` and the code of ${listOf(code)}` : ""}.`,
  };
}

const listOf = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
