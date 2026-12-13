/**
 * Keeps an answer to what Amro read. A model fills gaps from what projects usually are: a surname
 * read into a username, a contributor ranked by impression, a library the project never named, a
 * line number it didn't see. Saying less is better than saying something wrong, so each sentence
 * is checked against the evidence (the overview, what was on screen, the question and every tool
 * result) and left out when something specific in it isn't there:
 *
 * - a citation to a line it never saw, or to one that shares no word with the sentence;
 * - a commit id, link, file path or @username that no result named;
 * - a number that appears nowhere in the evidence;
 * - a proper name (a capitalised word) the evidence never uses;
 * - code that isn't in what was read;
 * - "X did the most" when the history ranks someone else first.
 *
 * Words without anything specific in them pass: the check can't tell a paraphrase from an
 * invention, so the system prompt asks for the rest.
 */

export interface Evidence {
  /** Everything the model was shown that counts as fact. */
  texts: string[];
  /** Files that exist in the project, read or not. */
  isFile?: (path: string) => boolean;
  /** People in the history, most commits first. */
  people?: { name: string; login?: string; commits: number }[];
}

export interface Grounded {
  text: string;
  /** Sentences or items left out. */
  left: number;
  /** What was left out, to tell the model. */
  dropped: string[];
}

/** Lines seen, by path: number to text. */
type Seen = Map<string, Map<number, string>>;

const STOP = new Set(
  `a an and are as at be been but by can could did do does each for from had has have how i if in
  into is it its it's just like may more most much no not now of on once one only or other our out
  over same she he so some such than that the their them then there these they this those though to
  too two up us very was we were what when where which while who whom why will with would yet you
  your also about after again all already always among another any anything around because before
  being below between both cannot do during either else enough even ever every few first here
  however instead last least less many might must neither never next none nor often others perhaps
  rather really since still therefore through thus together under unless until upon whether within
  without overall mostly mainly first second third yes sure note see look looks find found read
  reads says say said shows show uses use used based according likely seems appears whose`
    .split(/\s+/)
    .filter(Boolean),
);
/** Capitalised for reasons other than being a name. */
const ALWAYS = new Set(
  `forma amro markdown github git i ok readme todo api url json
  january february march april may june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/),
);

const lower = (s: string) => s.toLowerCase();
const words = (s: string) => lower(s).match(/[\p{L}\p{N}_][\p{L}\p{N}_'’-]*/gu) ?? [];
/** "it's" and "Shlok's" are the word they're made of. */
const bare = (w: string) => w.replace(/['’]s$/, "").replace(/['’-]+$/, "");

/** Every line a result showed, from numbered reads ("12| text") and cited hits ("a.md:12 text"). */
function seenLines(texts: string[]): Seen {
  const seen: Seen = new Map();
  const add = (p: string, n: number, text: string) => {
    if (!seen.has(p)) seen.set(p, new Map());
    const m = seen.get(p)!;
    m.set(n, `${m.get(n) ?? ""} ${text}`);
  };
  for (const t of texts) {
    let file: string | null = null;
    for (const line of t.split("\n")) {
      const head = /^(\S+\.\w+) \(\d+ lines\), lines \d+[–-]\d+:$/.exec(line);
      if (head) {
        file = head[1]!;
        continue;
      }
      const num = /^(\d+)\| ?(.*)$/.exec(line);
      if (num && file) {
        add(file, Number(num[1]), num[2]!);
        continue;
      }
      if (!num) file = null;
      for (const m of line.matchAll(/([\w@./-]+\.\w+):(\d+)\b\]?\s*(.*)/g)) {
        add(m[1]!, Number(m[2]), `${line} ${m[3] ?? ""}`);
      }
    }
  }
  return seen;
}

/** A path as cited, found among those seen: exact, or the end of a longer one. */
function seenPath(seen: Seen, p: string): Map<number, string> | null {
  if (seen.has(p)) return seen.get(p)!;
  for (const [k, v] of seen) if (k.endsWith(`/${p}`) || p.endsWith(`/${k}`)) return v;
  return null;
}

/** Words that carry meaning, for checking a citation is about the sentence. */
const meaningful = (s: string) =>
  new Set(
    words(s)
      .map(bare)
      .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w))
      .map((w) => w.slice(0, 6)),
  );

/** One citation is good when its line was seen and shares a word with the sentence near it. */
function citeHolds(seen: Seen, p: string, n: number, sentence: string): boolean {
  const lines = seenPath(seen, p);
  if (!lines) return false;
  const near = [n - 2, n - 1, n, n + 1, n + 2]
    .map((i) => lines.get(i))
    .filter((x): x is string => x !== undefined);
  if (!lines.has(n) && !near.length) return false;
  const said = meaningful(sentence.replace(/\[[^\]]*\]|【[^】]*】/g, " "));
  if (!said.size) return true;
  const there = meaningful(`${p} ${near.join(" ")}`);
  for (const w of said) if (there.has(w)) return true;
  return false;
}

/** The citations in a bracket: "a.md:3", "a.md:3-5", "a.md#L3", "a.md†L3", "a.md:3, 12". */
function citesIn(inner: string): { path: string; line: number }[] | null {
  const out: { path: string; line: number }[] = [];
  let last: string | null = null;
  for (const part of inner.split(/[,;]\s*/)) {
    const full =
      /^(?:\d+†)?([^\s:†#]+\.\w+)(?:[:†#]\s*|:?\s+lines?\s+)L?(\d+)(?:\s*[-–]\s*L?\d+)?$/i.exec(
        part.trim(),
      );
    if (full) {
      last = full[1]!;
      out.push({ path: last, line: Number(full[2]) });
      continue;
    }
    const more = /^L?(\d+)(?:\s*[-–]\s*L?\d+)?$/i.exec(part.trim());
    if (more && last) {
      out.push({ path: last, line: Number(more[1]) });
      continue;
    }
    return out.length ? out : null;
  }
  return out.length ? out : null;
}

/** Checks one sentence; returns it (perhaps with bad brackets taken out), or null to leave out. */
function checkSentence(s: string, ev: Ctx): string | null {
  let bad = false;
  let goodCites = 0;
  let badCites = 0;
  // Brackets: citations, commits, or something dressed as one ("[history: …]").
  let text = s.replace(/\[([^[\]\n]{2,300})\](?!\()|【([^【】\n]{2,300})】/g, (all, a, b) => {
    const inner = String(a ?? b);
    const commit = /^commit\s+([0-9a-f]{7,40})$/i.exec(inner.trim());
    if (commit) {
      if (ev.has(lower(commit[1]!))) return all;
      bad = true;
      return all;
    }
    const cites = citesIn(inner);
    if (cites) {
      const ok = cites.every((c) => citeHolds(ev.seen, c.path, c.line, s));
      if (ok) goodCites++;
      else badCites++;
      return ok ? all : "";
    }
    // A label written like a citation, which the page can't link and nothing backs.
    if (/^[\w .-]+:/.test(inner)) return "";
    return all;
  });
  if (bad) return null;
  // Every citation was wrong: what it says came from somewhere it didn't look.
  if (badCites && !goodCites) return null;
  text = text.replace(/\s+([.,;:])/g, "$1").replace(/ {2,}/g, " ");

  const plain = text
    .replace(/\[[^\]]*\]|【[^】]*】/g, " ")
    .replace(/\*\*|__|\*|_/g, "")
    .trim();

  // References written into the sentence: "docs/spec.md:23 says …"
  for (const m of plain.matchAll(/(?:^|[\s(“"`])([\w@./-]+\.[a-z]{1,5}):L?(\d+)\b/gi)) {
    if (!citeHolds(ev.seen, m[1]!, Number(m[2]), plain)) return null;
  }
  // Links.
  for (const m of plain.matchAll(/https?:\/\/[^\s)>\]]+/g)) {
    if (!ev.all.includes(m[0].replace(/[.,;:]+$/, ""))) return null;
  }
  const noLinks = plain.replace(/https?:\/\/[^\s)>\]]+/g, " ");
  // Paths: real files, or ones a result named.
  for (const m of noLinks.matchAll(
    /(?:^|[\s(“"`])((?:[\w@.-]+\/)+[\w@.-]*|[\w@-]+\.[a-z]{1,5})(?=[\s)”"`,;:]|\.(?:\s|$)|$)/gi,
  )) {
    const p = m[1]!.replace(/[.,;:]+$/, "");
    if (/^\d/.test(p) || /^(e\.g|i\.e|etc)\b/i.test(p)) continue;
    // "and/or", "frontend/backend": a pair of words, not a path.
    if (!/\.[a-z]{1,5}$/i.test(p) && (p.match(/\//g) ?? []).length < 2 && !p.endsWith("/"))
      continue;
    if (ev.all.includes(p) || ev.isFile?.(p)) continue;
    // A folder a result listed, with or without its slash.
    if (p.endsWith("/") && ev.all.includes(p.slice(0, -1))) continue;
    return null;
  }
  // Commit ids, however written.
  for (const m of noLinks.matchAll(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/gi)) {
    if (!ev.has(lower(m[0]))) return null;
  }
  // Usernames.
  for (const m of noLinks.matchAll(/(?:^|[^\w.])@([\w-]{1,39})\b/g)) {
    if (!ev.has(lower(m[1]!))) return null;
  }
  // Numbers, as they appear: "154", "1,204", "67%", "3.5".
  for (const m of noLinks.matchAll(/(?<![\w./-])\d[\d,]*(?:\.\d+)?(?![\w/])/g)) {
    const n = m[0].replace(/,/g, "").replace(/\.$/, "");
    if (!ev.numbers.has(n)) return null;
  }
  // Proper names: capitalised words the evidence never uses.
  const tokens = noLinks.match(/[\p{L}][\p{L}\p{N}'’-]*/gu) ?? [];
  for (const [i, t] of tokens.entries()) {
    if (!/^\p{Lu}/u.test(t)) continue;
    // The first word is capitalised anyway; it counts as a name only when one is plainly meant:
    // followed by another capitalised word ("Priya Shah") or owning something ("Priya's").
    if (i === 0 && !/['’]s$/.test(t) && !/^\p{Lu}/u.test(tokens[1] ?? "")) continue;
    const w = bare(lower(t));
    if (STOP.has(w) || ALWAYS.has(w) || ev.has(w)) continue;
    // A hyphenated name is fine if its parts are.
    if (w.includes("-") && w.split("-").every((x) => !x || ev.has(x) || STOP.has(x))) continue;
    return null;
  }
  if (!ranksHold(noLinks, ev)) return null;
  return text;
}

/** "X did the most", "the two most active": only the people the history ranks there. */
function ranksHold(s: string, ev: Ctx): boolean {
  const people = ev.people;
  if (!people?.length) return true;
  const claim =
    /\b(?:most (?:active|prolific|commits|contributions|changes)|(?:did|made|wrote|built) (?:the )?most|(?:top|main|lead(?:ing)?|biggest|largest|primary) (?:contributor|author|committer|developer)s?|largest share|most of the (?:commits|work|changes|code))\b/i.exec(
      s,
    );
  if (!claim || /\b(least|fewest|second)\b/i.test(s)) return true;
  // "Most of the work on the docs": a claim about one part, which the history may not rank.
  if (/^\s*(?:of the \w+ )?(?:on|in|for|to)\b/i.test(s.slice(claim.index + claim[0].length)))
    return true;
  const said = lower(s);
  const named = people
    .map((p, rank) => ({ p, rank }))
    .filter(({ p }) => {
      const first = lower(p.name.split(/\s+/)[0] ?? "");
      return (
        (first.length > 1 && new RegExp(`\\b${escape(first)}\\b`).test(said)) ||
        (p.login && new RegExp(`\\b${escape(lower(p.login))}\\b`).test(said))
      );
    });
  if (!named.length) return true;
  return named.every(({ rank }) => rank < named.length);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Ctx {
  all: string;
  has: (w: string) => boolean;
  numbers: Set<string>;
  seen: Seen;
  isFile?: (p: string) => boolean;
  people?: Evidence["people"];
}

function context(ev: Evidence): Ctx {
  const all = ev.texts.join("\n");
  const vocab = new Set<string>();
  for (const w of words(all)) {
    vocab.add(w);
    vocab.add(bare(w));
    for (const part of w.split(/[-_]/)) if (part) vocab.add(part);
  }
  // Names written in camelCase or PascalCase count by their parts too: "AuthService".
  for (const m of all.matchAll(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g)) vocab.add(lower(m[0]));
  const numbers = new Set<string>();
  for (const m of all.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    numbers.add(m[0]);
    numbers.add(m[0].replace(/,/g, ""));
  }
  // A commit is known by any start of its id.
  const hex = [...all.matchAll(/\b[0-9a-f]{7,40}\b/gi)].map((m) => lower(m[0]));
  return {
    all,
    has: (w) =>
      vocab.has(w) ||
      (/^[0-9a-f]{7,40}$/.test(w) && hex.some((h) => h.startsWith(w) || w.startsWith(h))),
    numbers,
    seen: seenLines(ev.texts),
    isFile: ev.isFile,
    people: ev.people,
  };
}

/** Splits a line into sentences, keeping what is between them. */
function sentences(line: string): string[] {
  return line.split(/(?<=[.!?])\s+(?=[\p{Lu}*[(“"`])/u);
}

/** The answer with what can't be backed up left out. */
export function ground(answer: string, evidence: Evidence): Grounded {
  const ev = context(evidence);
  const dropped: string[] = [];
  const out: string[] = [];
  const lines = answer.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    // Code: kept only when every line of it was read.
    if (/^\s*```/.test(line)) {
      const block = [line];
      let j = i + 1;
      while (j < lines.length && !/^\s*```/.test(lines[j]!)) block.push(lines[j++]!);
      if (j < lines.length) block.push(lines[j]!);
      i = j;
      const body = block
        .slice(1, -1)
        .map((l) => l.trim())
        .filter((l) => l.length >= 8);
      if (body.every((l) => ev.all.includes(l))) out.push(...block);
      else dropped.push(block.join("\n"));
      continue;
    }
    const lead = /^(\s*(?:[-*+]|\d+[.)])\s+|\s*>\s*)?(.*)$/.exec(line)!;
    const prefix = lead[1] ?? "";
    const body = lead[2] ?? "";
    if (!body.trim()) {
      out.push(line);
      continue;
    }
    const kept = sentences(body)
      .map((s) => {
        const ok = checkSentence(s, ev);
        if (ok === null) dropped.push(s.trim());
        return ok;
      })
      .filter((s): s is string => s !== null && s.trim() !== "");
    if (kept.length) out.push(prefix + kept.join(" "));
  }
  const text = out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // A lead-in with nothing after it ("Here's what they did:") says nothing.
  const said = text.replace(/^[^\n]*:\s*$/gm, "").trim();
  return { text: said ? text : "", left: dropped.length, dropped };
}
