/**
 * Name matching for entity resolution: tokenize, drop filler words, expand
 * common abbreviations and stem plurals so "Auth", "authentication" and
 * "User Authentication" can be compared.
 */

const STOP_WORDS = new Set(
  "a an the of for and or to with in on by from as at is are be been can could will would must should shall may might it its this that these those we our you your their via into using use".split(
    " ",
  ),
);

/** Abbreviations and spelling variants mapped to one canonical token. */
const ALIASES: Record<string, string> = {
  auth: "authentication",
  authn: "authentication",
  authz: "authorization",
  db: "database",
  dbs: "database",
  ui: "interface",
  docs: "documentation",
  doc: "documentation",
  repo: "repository",
  repos: "repository",
  config: "configuration",
  cfg: "configuration",
  env: "environment",
  infra: "infrastructure",
  k8s: "kubernetes",
  notif: "notification",
  notifs: "notification",
  perms: "permission",
  msg: "message",
  msgs: "message",
  signin: "signin",
  login: "signin",
  logon: "signin",
  signup: "signup",
  register: "signup",
  registration: "signup",
};

/** Two-word phrases collapsed to one token before splitting. */
const PHRASES: [RegExp, string][] = [
  [/\bsign[\s-]+in\b/g, "signin"],
  [/\blog[\s-]+in\b/g, "signin"],
  [/\bsign[\s-]+up\b/g, "signup"],
  [/\be[\s-]+mail\b/g, "email"],
  [/\bto[\s-]?do\b/g, "todo"],
];

export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 4 && w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 6 && w.endsWith("ing")) {
    w = w.slice(0, -3);
    if (/([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1);
  }
  return w;
}

/** Tokens of a name or sentence, normalized for comparison. */
export function tokens(text: string): string[] {
  let s = text
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[`*_~]/g, "")
    .replace(/'s\b/g, "");
  for (const [re, rep] of PHRASES) s = s.replace(re, rep);
  const out: string[] = [];
  for (const raw of s.split(/[^a-z0-9]+/)) {
    if (!raw || STOP_WORDS.has(raw)) continue;
    const t = ALIASES[raw] ?? stem(raw);
    if (t.length < 2 && !/^\d$/.test(t)) continue;
    out.push(ALIASES[t] ?? t);
  }
  return out;
}

export const tokenSet = (text: string) => new Set(tokens(text));

/** Strip list numbering, ADR prefixes and trailing punctuation from a heading. */
export function cleanName(heading: string): string {
  return (
    heading
      .replace(/<[^>]+>/g, " ")
      .replace(/^\s*(\d+[.)]|[ivx]+[.)])\s+/i, "")
      // Step markers: "② Train", "❸ Deploy".
      .replace(/^\s*[\u2460-\u2473\u24F5-\u24FE\u2776-\u2793]\s*/, "")
      // Emoji in front of a name: "📋 Team checklist" is "Team checklist".
      .replace(/^\s*(?:\p{Extended_Pictographic}\uFE0F?\u200D?)+\s*/u, "")
      .replace(/[`*_]/g, "")
      .replace(/\s+/g, " ")
      .replace(/[:.\s]+$/, "")
      .trim()
  );
}

/** Similarity of two token sets: 1 for the same tokens, containment-based otherwise. */
export function setSimilarity(A: Set<string>, B: Set<string>): number {
  if (A.size === 0 || B.size === 0) return 0;
  let shared = 0;
  for (const t of A) if (B.has(t)) shared++;
  if (shared === A.size && shared === B.size) return 1;
  const containment = shared / Math.min(A.size, B.size);
  const jaccard = shared / (A.size + B.size - shared);
  // Full containment with at most one extra word ("Authentication" vs "User authentication").
  if (containment === 1 && Math.abs(A.size - B.size) <= 1) return 0.8;
  return jaccard;
}

/** Similarity of two names. */
export const nameSimilarity = (a: string, b: string) => setSimilarity(tokenSet(a), tokenSet(b));

/** Same thing, for merging entities of the same type across docs. */
export const sameName = (a: string, b: string) => nameSimilarity(a, b) >= 0.8;

/**
 * Does `text` mention the entity called `name`? Every token of the name has to
 * appear in the text, and very short single-token names are ignored.
 */
export function mentions(text: string | Set<string>, name: string | Set<string>): boolean {
  const T = typeof text === "string" ? tokenSet(text) : text;
  const N = typeof name === "string" ? tokenSet(name) : name;
  if (N.size === 0) return false;
  if (N.size === 1 && [...N][0]!.length < 4) return false;
  for (const t of N) if (!T.has(t)) return false;
  return true;
}

/** URL-safe id fragment for a name. */
export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "item"
  );
}
