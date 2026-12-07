/**
 * Quantity claims: lines in the docs that say something measures an amount, such as
 * "Session expiry | 24 hours" or "Sessions expire after **7 days**".
 */
import { featureFolder, isTemplate } from "../model/folders.js";
import type { Entity, ProjectModel } from "../model/types.js";
import type { SourceAnchor } from "../parse/types.js";
import type { ScannedDoc } from "../scan.js";
import { concepts, measuresIn, stem } from "./text.js";
import type { Claim, Quantity } from "./types.js";

/** History and plans for later describe other times than now, so their numbers are not claims. */
const SKIP_KINDS = new Set(["changelog", "progress", "roadmap"]);

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  sixty: 60,
};

const TIME: [RegExp, number][] = [
  [/^(ms|msecs?|millis|milliseconds?)$/i, 0.001],
  [/^(s|secs?|seconds?)$/i, 1],
  [/^(m|mins?|minutes?)$/i, 60],
  [/^(h|hrs?|hours?)$/i, 3600],
  [/^(d|days?)$/i, 86400],
  [/^(w|wks?|weeks?)$/i, 604800],
  [/^(months?)$/i, 2592000],
  [/^(y|yrs?|years?)$/i, 31536000],
];
const SIZE: [RegExp, number][] = [
  [/^(b|bytes?)$/i, 1],
  [/^(kb|kib|kilobytes?)$/i, 1024],
  [/^(mb|mib|megabytes?)$/i, 1024 ** 2],
  [/^(gb|gib|gigabytes?)$/i, 1024 ** 3],
];

const NUM = `(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?|(?:${Object.keys(NUMBER_WORDS).join("|")})\\b(?!'))`;
/** A number and the word after it: "7 days", "24h", "5 failed attempts" (one word may sit between). */
const QUANTITY = new RegExp(
  // Not part of a version, date, path or identifier: "1.2.3", "2026-12-07", "v2", "#12".
  `(?<![\\w.\\-/:#])${NUM}(?!\\d|\\.\\d|[-/:]\\w)(?:\\s*(%|percent\\b)|([\\s-]?)([a-z]+)\\b(?:\\s+([a-z]+)\\b)?)?`,
  "gi",
);

const toNumber = (s: string) => NUMBER_WORDS[s.toLowerCase()] ?? Number(s.replace(/,/g, ""));

/** Words that a count may be of. Anything else after a number is not counted. */
const COUNTABLE =
  /^(attempts?|retries|tries|times|characters?|chars|requests?|items?|entries|members?|users?|records?|rows?|results?|files?|uploads?|connections?|workers?|threads?|digits?|letters?|rounds?|levels?|tokens?|sessions?|devices?|failures?|logins?|reminders?|emails?|messages?|notifications?|contacts?|projects?|seats?|calls?|jobs?|keys?|tags?|pages?|columns?|steps?)$/i;

/** Every quantity in a piece of text, with the span it was read from. */
export function quantitiesIn(text: string): (Quantity & { index: number })[] {
  const out: (Quantity & { index: number })[] = [];
  for (const m of text.matchAll(QUANTITY)) {
    const [whole, numText, pct, sep, w1, w2] = m;
    const value = toNumber(numText!);
    // "022" and "007" are ids, not amounts.
    if (!Number.isFinite(value) || /^0\d/.test(numText!)) continue;
    const index = m.index;
    if (pct) {
      out.push({ value, dim: "percent", raw: whole.trim(), index });
      continue;
    }
    // A unit may follow directly ("7 days") or after one adjective ("5 failed attempts").
    const unitOf = (w?: string) => {
      // One-letter units only right after the digits: "24h", "5s", not "one s".
      if (!w || (w.length === 1 && (sep || !/\d$/.test(numText!)))) return null;
      for (const [re, k] of TIME) if (re.test(w)) return { dim: "time" as const, k };
      for (const [re, k] of SIZE) if (re.test(w)) return { dim: "size" as const, k };
      return null;
    };
    const unit = unitOf(w1);
    if (unit) {
      out.push({ value: value * unit.k, dim: unit.dim, raw: `${numText} ${w1}`.trim(), index });
      continue;
    }
    const noun = [w1, w2].find((w) => w && COUNTABLE.test(w));
    if (noun) {
      const raw = whole.slice(0, whole.toLowerCase().indexOf(noun.toLowerCase()) + noun.length);
      out.push({ value, dim: "count", raw: raw.trim(), index, noun: stem(noun) });
    } else if (!w1 && /^\d+$/.test(numText!)) {
      out.push({ value, dim: "count", raw: numText!, index });
    }
  }
  return out;
}

/** A subject that is one identifier names a setting: `SESSION_LIFETIME`, `auth.password_timeout`. */
export function settingKey(subject: string): string | undefined {
  const s = subject.trim().replace(/^`|`$/g, "");
  return /^[A-Za-z][\w.-]*$/.test(s) && /[_.]|[a-z][A-Z]/.test(s) ? s : undefined;
}

/** "Max login retries", "5" → a count; "Session expiry", "24 hours" → a time. */
function cellQuantity(cell: string): Quantity | null {
  const qs = quantitiesIn(cell);
  if (qs.length !== 1) return null;
  const q = qs[0]!;
  // The cell should be the amount and little else: "24 hours", "5", "up to 10 MB".
  if (cell.replace(q.raw, "").replace(/[^a-z]/gi, "").length > 12) return null;
  const { index: _index, ...quantity } = q;
  return quantity;
}

const GENERIC_HEADER =
  /^(value|values|default|setting|amount|number|rule|details?|description|notes?|limit|)$/i;

const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z*_`"])/);

/** Locates the most specific entity whose source covers a line. */
export function entityLocator(model: ProjectModel) {
  const RANK: Partial<Record<Entity["type"], number>> = {
    requirement: 0,
    "ui-component": 1,
    component: 2,
    decision: 3,
    feature: 4,
  };
  const byPath = new Map<string, { id: string; start: number; end: number; rank: number }[]>();
  for (const e of model.entities) {
    const rank = RANK[e.type];
    if (rank === undefined) continue;
    for (const s of e.sources) {
      const list = byPath.get(s.anchor.path) ?? [];
      list.push({ id: e.id, start: s.anchor.startLine, end: s.anchor.endLine, rank });
      byPath.set(s.anchor.path, list);
    }
  }
  return (path: string, line: number): string | undefined => {
    let best: { id: string; size: number; rank: number } | undefined;
    for (const r of byPath.get(path) ?? []) {
      if (line < r.start || line > r.end) continue;
      const size = r.end - r.start;
      if (!best || size < best.size || (size === best.size && r.rank < best.rank)) {
        best = { id: r.id, size, rank: r.rank };
      }
    }
    return best?.id;
  };
}

/** Quantity claims in the docs. Only lines that name what is measured count. */
export function extractClaims(docs: ScannedDoc[], model: ProjectModel): Claim[] {
  const claims: Claim[] = [];
  const locate = entityLocator(model);
  let scope: string | undefined;
  const add = (
    subject: string,
    text: string,
    quantity: Quantity,
    anchor: SourceAnchor,
    group?: string,
  ) => {
    const cs = concepts(subject);
    const key = settingKey(subject);
    // "Sessions expire after 7 days" names a measure (expiry); "Founded in 2019 by 3 people" does not.
    if (!measuresIn(cs).length) return;
    const entityId = locate(anchor.path, anchor.startLine);
    claims.push({
      id: `claim:${anchor.path}:${anchor.startLine}:${claims.length}`,
      subject,
      text,
      quantity,
      concepts: cs,
      anchor,
      ...(entityId ? { entityId } : {}),
      ...(key ? { key } : {}),
      ...(scope ? { scope } : {}),
      ...(group ? { group } : {}),
    });
  };

  for (const doc of docs) {
    if (SKIP_KINDS.has(doc.classification.kind) || isTemplate(doc.path)) continue;
    scope = featureFolder(doc.path)?.dir;

    for (const table of doc.tables) {
      const group = `${doc.path}:${table.anchor.startLine}`;
      table.rows.forEach((row, i) => {
        const anchor = rowAnchor(table.anchor, i);
        for (let j = 1; j < row.length; j++) {
          const q = cellQuantity(row[j]!);
          if (!q) continue;
          // Rows keyed by a file path or a number list files or runs, not settings.
          if (/\/|\.\w{2,4}$/.test(row[0]!.trim()) || !/[a-z]/i.test(row[0]!)) continue;
          const header = table.header[j] ?? "";
          const subject = GENERIC_HEADER.test(header.trim()) ? row[0]! : `${row[0]} ${header}`;
          add(subject, `${row[0]}: ${row[j]}`, q, anchor, group);
        }
      });
    }

    const prose = [...doc.paragraphs, ...doc.listItems];
    for (const block of prose) {
      for (const sentence of sentences(block.text)) {
        // "with SESSION_LIFETIME=1 in .env" sets a value for a test; it does not state the default.
        if (/\b[A-Z][A-Z0-9_]{2,}=\S/.test(sentence)) continue;
        const qs = quantitiesIn(sentence);
        // A bare number in prose says nothing about what it counts.
        const real = qs.filter((q) => q.dim !== "count" || q.noun);
        for (const { index, ...q } of real) {
          add(windowAt(sentence, index, q.raw.length), sentence, q, block.anchor);
        }
      }
    }
  }
  return claims;
}

/**
 * The words around an amount, which are what it is about: up to eight words before it and three
 * after, inside its clause. The amount's own words are left out: "a 60 character name" is not
 * about a length limit just because it counts characters.
 */
export function windowAt(sentence: string, index: number, length: number): string {
  const before = sentence
    .slice(0, index)
    .split(/[;:()[\]]|,\s|\s[-–—]\s/)
    .pop()!;
  const after = sentence.slice(index + length).split(/[;:,()[\].]|\s[-–—]\s/)[0]!;
  const b = before.trim().split(/\s+/).slice(-8).join(" ");
  const a = after.trim().split(/\s+/).slice(0, 3).join(" ");
  return `${b} … ${a}`.trim();
}

/** Table rows are one per line, after the header and the delimiter row. */
const rowAnchor = (table: SourceAnchor, i: number): SourceAnchor => {
  const line = Math.min(table.startLine + 2 + i, table.endLine);
  return { path: table.path, startLine: line, endLine: line };
};

/** "24 hours" → "24 hours"; 604800 s → "7 days". For messages. */
export function formatQuantity(q: Pick<Quantity, "value" | "dim">): string {
  if (q.dim === "percent") return `${q.value}%`;
  if (q.dim === "count") return q.value.toLocaleString("en-US");
  const units: [number, string][] =
    q.dim === "time"
      ? [
          [31536000, "year"],
          [86400, "day"],
          [3600, "hour"],
          [60, "minute"],
          [1, "second"],
          [0.001, "millisecond"],
        ]
      : [
          [1024 ** 3, "GB"],
          [1024 ** 2, "MB"],
          [1024, "KB"],
          [1, "byte"],
        ];
  for (const [k, name] of units) {
    const n = q.value / k;
    if (
      n >= 1 &&
      Number.isInteger(Math.round(n * 1000) / 1000) &&
      Math.abs(n - Math.round(n)) < 1e-9
    ) {
      const r = Math.round(n);
      return q.dim === "size" ? `${r} ${name}` : `${r} ${name}${r === 1 ? "" : "s"}`;
    }
  }
  return `${q.value} ${q.dim === "time" ? "seconds" : "bytes"}`;
}
