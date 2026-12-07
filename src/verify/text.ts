/**
 * Words for matching docs to code and docs to docs: split identifiers and sentences the same
 * way, stem them crudely, and fold synonyms ("expiry", "ttl", "lifetime") into one concept.
 */

const STOP = new Set(
  `a an the and or but of to in on at by for with from into onto over under as is are was were be
  been being it its this that these those there their they them we our you your he she his her
  can could should would must may might will shall do does did done has have had not no yes all
  any each every some such than then so if when while where which who whom what how why also only
  just very more less about after before between within without per via using use used
  system user users app application feature support supports allow allows allowed able new get set
  make makes value values default number amount total time times`.split(/\s+/),
);

/** Folded concepts: the first word of each group stands for all of them. */
const SYNONYMS: string[][] = [
  ["lifetime", "expir", "ttl", "maxage", "validity"],
  ["timeout", "timeouts"],
  ["interval", "every", "frequenc", "poll", "cron"],
  ["lockout", "lock", "cooldown", "ban", "block", "throttl"],
  ["attempt", "retr", "tri", "tries"],
  ["max", "maximum", "limit", "cap", "exceed", "up", "most"],
  ["min", "minimum", "least", "minim"],
  ["length", "size", "long", "char", "character", "characters"],
  ["rate", "ratelimit"],
  ["delay", "wait", "backoff"],
  ["window"],
  ["port"],
  ["login", "signin", "logon", "authentic", "auth"],
  ["password", "passwd", "pwd"],
  ["token", "jwt"],
  ["session", "sess"],
  ["remov", "delet", "destroy"],
  ["creat", "add", "insert", "new"],
  ["updat", "edit", "modif", "chang"],
];

const FOLD = new Map<string, string>();
for (const group of SYNONYMS) for (const w of group) FOLD.set(w, group[0]!);

/** Concepts that say what is measured, as opposed to what it is measured on. */
export const MEASURES = new Set([
  "lifetime",
  "timeout",
  "interval",
  "lockout",
  "attempt",
  "max",
  "min",
  "length",
  "rate",
  "delay",
  "window",
  "port",
]);

/** Unit words never name a concept. */
const UNITS =
  /^(ms|millisecond|second|sec|minute|min|hour|hr|day|week|month|year|kb|mb|gb|kib|mib|gib|byte|percent|s|m|h|d)s?$/;

/** Crude stemming: enough to make "expires", "expiry" and "expiration" one word. */
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3) return w;
  const s = w.replace(/(ations?|ings?|ies|ied|ed|es|s|y|e)$/, "");
  return s.length >= 3 ? s : w;
}

/** Words in identifiers and prose: `SESSION_TTL_SECONDS`, `maxAge`, `sign-in` all split. */
export function words(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .replace(/sign[\s-]?up/g, "signup")
    .replace(/sign[\s-]?in/g, "signin")
    .replace(/log[\s-]in/g, "login")
    .replace(/time[\s-]out/g, "timeout")
    .replace(/max[\s-]?age/g, "maxage")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Folded, stemmed concepts in a text, without stop words, units or bare numbers. */
export function concepts(text: string): string[] {
  return [...conceptWords(text).keys()];
}

/** Each concept in a text with the first word that gave it, for messages: teammat → "teammate". */
export function conceptWords(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const w of words(text)) {
    if (STOP.has(w) || /^\d+$/.test(w)) continue;
    const s = stem(w);
    if (UNITS.test(w) || UNITS.test(s) || STOP.has(s)) continue;
    const c = FOLD.get(s) ?? FOLD.get(w) ?? s;
    if (!out.has(c)) out.set(c, w);
  }
  return out;
}

export const measuresIn = (cs: string[]) => cs.filter((c) => MEASURES.has(c));
export const objectsIn = (cs: string[]) => cs.filter((c) => !MEASURES.has(c));
