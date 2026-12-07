/**
 * Reading literal values out of source code: numbers, arithmetic on numbers, durations in the
 * common library spellings, and the default of an environment lookup. Anything that is not a
 * literal (a call, a variable) reads as null: the index only records values it can be sure of.
 */

export type TimeUnit = "ms" | "s" | "min" | "h" | "d";

export const UNIT_SECONDS: Record<TimeUnit, number> = {
  ms: 0.001,
  s: 1,
  min: 60,
  h: 3600,
  d: 86400,
};

export interface LiteralValue {
  /** The value as written, trimmed. */
  raw: string;
  /** Numeric value, when the literal is a number or arithmetic on numbers. */
  number?: number;
  /** The number's time unit, when the code or the name says what it is. */
  unit?: TimeUnit;
  /** String or boolean literals. */
  text?: string;
}

/** Evaluates `7 * 24 * 60 * 60`, `1_000`, `(15 + 5) * 60`. Null for anything else. */
export function evalNumber(expr: string): number | null {
  const src = expr.replace(/(\d)_(?=\d)/g, "$1").trim();
  if (!/^[\d\s.+\-*/()]+$/.test(src) || !/\d/.test(src)) return null;
  const tokens = src.match(/\d+(?:\.\d+)?|[+\-*/()]/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];

  function primary(): number | null {
    const t = next();
    if (t === undefined) return null;
    if (t === "(") {
      const v = sum();
      return next() === ")" ? v : null;
    }
    if (t === "-") {
      const v = primary();
      return v === null ? null : -v;
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  function product(): number | null {
    let v = primary();
    while (v !== null && (peek() === "*" || peek() === "/")) {
      const op = next();
      const r = primary();
      if (r === null) return null;
      v = op === "*" ? v * r : r === 0 ? null : v / r;
    }
    return v;
  }
  function sum(): number | null {
    let v = product();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = next();
      const r = product();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  const v = sum();
  return v !== null && i === tokens.length ? v : null;
}

const UNIT_WORDS: [RegExp, TimeUnit][] = [
  [/^(ms|msecs?|millis(econds?)?|milliseconds?)$/i, "ms"],
  [/^(s|secs?|seconds?)$/i, "s"],
  [/^(m|mins?|minutes?)$/i, "min"],
  [/^(h|hrs?|hours?)$/i, "h"],
  [/^(d|days?)$/i, "d"],
  [/^(w|weeks?)$/i, "d"],
];

/** "minutes" → min. Weeks read as days, so the caller multiplies by 7 when it sees one. */
export function unitWord(word: string): TimeUnit | null {
  for (const [re, unit] of UNIT_WORDS) if (re.test(word)) return unit;
  return null;
}

const isWeek = (word: string) => /^(w|weeks?)$/i.test(word);

/** "7d", "24h", "15 minutes", "1 week": the `ms` / jsonwebtoken / Go style. Seconds or null. */
export function durationLiteral(text: string): number | null {
  const parts = [...text.trim().matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)];
  if (!parts.length) return null;
  if (
    parts
      .map((p) => p[0])
      .join("")
      .replace(/\s/g, "") !== text.replace(/[\s,]|and/g, "")
  )
    return null;
  let total = 0;
  for (const [, n, word] of parts) {
    const unit = unitWord(word!);
    if (!unit) return null;
    total += Number(n) * UNIT_SECONDS[unit] * (isWeek(word!) ? 7 : 1);
  }
  return total;
}

/** The unit a name implies: `SESSION_TTL_MS` → ms, `timeoutSeconds` → s, `lifetime_minutes` → min. */
export function unitFromName(name: string): TimeUnit | null {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const last = words.at(-1);
  if (!last || words.length < 2 || isWeek(last)) return null;
  // A bare "S", "M" or "H" suffix is too easy to misread (`MAX_ITEMS`), so ask for a word.
  return last.length > 2 || /^ms$/i.test(last) ? unitWord(last) : null;
}

const GO_UNITS: Record<string, TimeUnit> = {
  Millisecond: "ms",
  Second: "s",
  Minute: "min",
  Hour: "h",
};
const JAVA_UNITS: Record<string, TimeUnit> = {
  Millis: "ms",
  Seconds: "s",
  Minutes: "min",
  Hours: "h",
  Days: "d",
};

function stripQuotes(s: string): string | null {
  const m = s.match(/^(['"`])(.*)\1$/s);
  return m ? m[2]! : null;
}

/**
 * Reads the value side of an assignment. `name` helps decide the unit of a bare number.
 * Returns null when the value is not a literal.
 */
export function parseValue(rawInput: string, name = ""): LiteralValue | null {
  let raw = rawInput
    .trim()
    .replace(/[;,]+$/, "")
    .replace(/\s+as\s+const$/, "")
    .trim();
  if (!raw) return null;

  // Environment lookups: keep their default, which is what the code does when nothing is set.
  const env =
    raw.match(/^env\(\s*['"][^'"]+['"]\s*,\s*(.+)\)$/) ??
    raw.match(/^(?:os\.)?(?:getenv|environ\.get)\(\s*['"][^'"]+['"]\s*,\s*(.+)\)$/) ??
    raw.match(
      /^(?:Number|parseInt|parseFloat)\(\s*process\.env\.\w+\s*(?:\?\?|\|\|)\s*(.+?)(?:\s*,\s*10)?\)$/,
    ) ??
    raw.match(/^process\.env\.\w+\s*(?:\?\?|\|\|)\s*(.+)$/) ??
    raw.match(/^ENV\.fetch\(\s*['"][^'"]+['"]\s*(?:,\s*(.+))?\)$/);
  if (env) {
    if (!env[1]) return null;
    raw = env[1].trim();
    const inner = parseValue(raw, name);
    return inner && { ...inner, raw };
  }

  const quoted = stripQuotes(raw);
  if (quoted !== null) {
    const seconds = durationLiteral(quoted);
    if (seconds !== null) return { raw, number: seconds, unit: "s", text: quoted };
    const n = evalNumber(quoted);
    if (n !== null && /^\s*[\d.]+\s*$/.test(quoted)) return withUnit({ raw, number: n }, name);
    return { raw, text: quoted };
  }
  if (/^(true|false|True|False|null|nil|None)$/.test(raw)) return { raw, text: raw.toLowerCase() };

  const n = evalNumber(raw);
  if (n !== null) {
    // `7 * 24 * 60 * 60 * 1000` is milliseconds: a trailing `* 1000` after seconds arithmetic.
    if (/\*\s*60\b.*\*\s*1_?000\s*$/.test(raw)) return { raw, number: n, unit: "ms" };
    return withUnit({ raw, number: n }, name);
  }

  // Go: 24 * time.Hour, time.Minute * 15
  const go = raw.match(/^(?:([\d_.]+)\s*\*\s*)?time\.(\w+?)s?(?:\s*\*\s*([\d_.]+))?$/);
  if (go && GO_UNITS[go[2]!]) {
    const k = evalNumber(go[1] ?? go[3] ?? "1") ?? 1;
    return { raw, number: k * UNIT_SECONDS[GO_UNITS[go[2]!]!], unit: "s" };
  }
  // Java / Kotlin: Duration.ofDays(7)
  const java = raw.match(/^Duration\.of(\w+)\(\s*([\d_.]+)L?\s*\)$/);
  if (java && JAVA_UNITS[java[1]!]) {
    const k = evalNumber(java[2]!)!;
    return { raw, number: k * UNIT_SECONDS[JAVA_UNITS[java[1]!]!], unit: "s" };
  }
  // Python: timedelta(days=7, hours=1)
  const td = raw.match(/^(?:datetime\.)?timedelta\((.*)\)$/);
  if (td) {
    let total = 0;
    for (const [, key, val] of td[1]!.matchAll(/(\w+)\s*=\s*([\d_.]+)/g)) {
      const unit = unitWord(key!);
      if (!unit) return null;
      total += Number(val!.replace(/_/g, "")) * UNIT_SECONDS[unit] * (isWeek(key!) ? 7 : 1);
    }
    return total ? { raw, number: total, unit: "s" } : null;
  }
  // Ruby: 7.days, 30.minutes
  const rb = raw.match(/^([\d_.]+)\.(\w+)$/);
  if (rb && unitWord(rb[2]!)) {
    const unit = unitWord(rb[2]!)!;
    const k = Number(rb[1]!.replace(/_/g, "")) * (isWeek(rb[2]!) ? 7 : 1);
    return { raw, number: k * UNIT_SECONDS[unit], unit: "s" };
  }
  return null;
}

function withUnit(v: LiteralValue, name: string): LiteralValue {
  const unit = unitFromName(name);
  return unit ? { ...v, unit } : v;
}

/** A number with a unit, in seconds. */
export const toSeconds = (n: number, unit: TimeUnit) => n * UNIT_SECONDS[unit];
