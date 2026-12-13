/**
 * What the user changed in an idea's form by hand. Kept apart from the form and laid over it, so
 * their corrections are still there after the idea is shaped again.
 */
import type { IdeaFeature, IdeaForm, IdeaPart, IdeaRule, IdeaSuggestion } from "./types.js";

/**
 * Changed items by key: the name Forma gave it, or "+…" for one the user added. Null is one they
 * dropped. A part's `uses` holds keys, so renaming one part never breaks what another uses.
 */
export interface IdeaEdits {
  name?: string;
  features: Record<string, IdeaFeature | null>;
  parts: Record<string, IdeaPart | null>;
  /** Rules for the docs taken up from Amro, by their name in lower case. */
  rules?: Record<string, IdeaRule>;
}

export const NO_EDITS: IdeaEdits = { features: {}, parts: {} };

export const hasEdits = (e: IdeaEdits) =>
  e.name !== undefined ||
  Object.keys(e.features).length + Object.keys(e.parts).length + Object.keys(e.rules ?? {}).length >
    0;

const isAdded = (key: string) => key.startsWith("+");

/** A key for something new, unlike any there is. */
export function addedKey(taken: Record<string, unknown>): string {
  let n = 1;
  while (`+${n}` in taken) n++;
  return `+${n}`;
}

/** The items in order with their keys: Forma's, changed or dropped in place, then the user's. */
export function keyed<T extends { name: string }>(
  items: readonly T[],
  edits: Record<string, T | null>,
): { key: string; item: T }[] {
  // One the user changed stays, even when a new reading no longer has it.
  const own = Object.entries(edits).filter(
    (e): e is [string, T] => e[1] !== null && !items.some((i) => i.name === e[0]),
  );
  const names = new Set(
    Object.values(edits)
      .filter((i) => i !== null)
      .map((i) => i.name.toLowerCase()),
  );
  return [
    ...items.flatMap((i) => {
      const edit = edits[i.name];
      if (edit === null) return [];
      if (edit) return [{ key: i.name, item: edit }];
      // A new reading may have found what the user had already added.
      return names.has(i.name.toLowerCase()) ? [] : [{ key: i.name, item: i }];
    }),
    ...own.map(([key, item]) => ({ key, item })),
  ];
}

/** The form with the user's changes in it. */
export function applyEdits(form: IdeaForm, edits: IdeaEdits): IdeaForm {
  if (!hasEdits(edits)) return form;
  const parts = keyed(form.parts, edits.parts);
  const names = new Map(parts.map((p) => [p.key, p.item.name]));
  const rules = Object.values(edits.rules ?? {});
  return {
    ...form,
    ...(rules.length ? { rules } : {}),
    name: edits.name !== undefined ? edits.name || null : form.name,
    features: keyed(form.features, edits.features).map((f) => f.item),
    parts: parts.map(({ key, item }) => ({
      ...item,
      uses: [
        ...new Set(item.uses.filter((u) => u !== key).flatMap((u) => names.get(u) ?? [])),
      ].filter((u) => u !== item.name),
    })),
  };
}

/** Edits with one item changed, or dropped with null. */
export function withEdit<T>(
  edits: Record<string, T | null>,
  key: string,
  item: T | null,
): Record<string, T | null> {
  const { [key]: _was, ...rest } = edits;
  // Nothing remembers an added item that was dropped again.
  return item === null && isAdded(key) ? rest : { ...rest, [key]: item };
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Whether the idea, as it is now, already follows a suggestion. */
export const follows = (form: IdeaForm, s: IdeaSuggestion) =>
  s.do === "rule"
    ? (form.rules ?? []).some((r) => sameName(r.name, s.name))
    : s.do === "name"
      ? sameName(form.name ?? "", s.what)
      : // An answer is the user's, kept apart from the edits; the page says whether it is given.
        s.do === "answer"
        ? false
        : form.features.some((f) => sameName(f.name, s.name)) === (s.do === "add");

/** The edits after taking up a suggestion, or taking it back. `form` is without any edits. */
export function followed(
  form: IdeaForm,
  edits: IdeaEdits,
  s: IdeaSuggestion,
  on: boolean,
): IdeaEdits {
  if (s.do === "answer") return edits;
  if (s.do === "name") {
    const { name: _was, ...rest } = edits;
    return on ? { ...rest, name: s.what } : rest;
  }
  if (s.do === "rule") {
    const { [s.name.toLowerCase()]: _was, ...rest } = edits.rules ?? {};
    const rule = { name: s.name, text: s.what, file: s.file ?? "AGENTS.md" };
    return { ...edits, rules: on ? { ...rest, [s.name.toLowerCase()]: rule } : rest };
  }
  const there = (s.do === "add") === on;
  const key = keyed(form.features, edits.features).find((f) => sameName(f.item.name, s.name))?.key;
  if (there === (key !== undefined)) return edits;
  if (key !== undefined) return { ...edits, features: withEdit(edits.features, key, null) };
  // One of Forma's own that was dropped comes back as it was.
  const own = form.features.find((f) => sameName(f.name, s.name));
  if (own) {
    const { [own.name]: _dropped, ...rest } = edits.features;
    return { ...edits, features: rest };
  }
  const item = { name: s.name, what: s.what };
  return { ...edits, features: withEdit(edits.features, addedKey(edits.features), item) };
}
