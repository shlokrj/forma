/**
 * How people want their coding agent to work, as they say it in passing: "make sure it doesn't
 * cocommit", "never push", "use pnpm". Each is a rule for AGENTS.md. Matched only on plain,
 * particular wording, and where a word means something in a product too ("push notifications",
 * "confirm before deleting a chore"), only with git or the agent named as well: a rule nobody
 * asked for is worse than none.
 */
import type { IdeaSuggestion } from "./types.js";

interface Convention {
  name: string;
  /** The rule, as AGENTS.md should say it. */
  rule: string | ((m: RegExpMatchArray, question: string) => string);
  why: string;
  test: RegExp;
  /** Said as well, somewhere in the question, when `test` alone could be about the product. */
  also?: RegExp;
}

const NOT = String.raw`(?:don'?t|dont|do not|never|not|no|stop|shouldn'?t|mustn'?t|can'?t|cannot)`;
/** Git, or the agent, named. */
const WORK =
  /\b(?:git|github|commits?|committing|repo|repository|merge|pull requests?|prs?|agents?|claude|codex|cursor|copilot|ai|llm|the model|trailers?|history|agents\.md|claude\.md)\b/i;

export const CONVENTIONS: readonly Convention[] = [
  {
    name: "Commit as me alone",
    rule: "Commit as me alone: never add a Co-authored-by line, or name an AI or yourself as an author, in any commit.",
    why: "You are the only author of the project's history.",
    test: /\bco[\s-]?commit\w*|\bcocommit\w*|\bco[\s-]?author(?:s|ed|ing)?\b|\bco-?authored-?by\b|\bsole (?:author|committer)\b|\bonly (?:one|person) (?:committing|who commits)\b|\b(?:add|list|name|credit)\w* (?:itself|yourself|claude|the ai|ai) (?:as|to) (?:an? )?(?:author|contributor)/i,
    also: WORK,
  },
  {
    name: "Conventional commits",
    rule: (_m, q) =>
      `Write commit messages as ${/\blower[\s-]?case\b|\blowercase\b/i.test(q) ? "lowercase " : ""}conventional commits, like "feat: add sign-in" or "fix: keep the list in order".`,
    why: "The history reads the same all the way down.",
    test: /\bconventional[\s-]*(?:style[\s-]*)?commits?\b|\bcommit (?:messages? )?(?:in|with|using|like) (?:feat|fix)\b/i,
  },
  {
    name: "A commit per feature",
    rule: "Commit each feature when it is finished and its tests pass, one commit per feature.",
    why: "Each change can be read, and undone, on its own.",
    test: /\bcommit (?:for |after |once )?(?:each|every|per) (?:feature|change|task|step)\b|\b(?:one|a) commit (?:per|for each|for every) (?:feature|change|task)\b|\bsmall(?:er)? commits\b|\bcommit (?:often|frequently)\b|\bcommit (?:for |after )?(?:every|each) (?:feature|thing) (?:is )?(?:done|completed?|finished)\b/i,
  },
  {
    name: "Never push",
    rule: "Never push. Commit locally and leave pushing to me.",
    why: "You decide what leaves your machine.",
    test: new RegExp(
      String.raw`\b${NOT}\s+(?:\w+\s+){0,2}push(?:ing)?(?=\s*(?:$|[.,!;)]|(?:to )?(?:github|git|the remote|remote|origin)\b|(?:any(?:thing)?|it|code|commits?|changes|the code|your (?:work|changes|commits))\b))|\bi(?:'ll| will|'d rather)? push (?:it |things |everything )?myself\b|\bleave (?:the )?push(?:ing)? to me\b|\bonly i (?:can |should |will )?push\b`,
      "i",
    ),
  },
  {
    name: "Keep history as it is",
    rule: "Never force-push, rebase shared work or otherwise rewrite history.",
    why: "Rewritten history loses work that can't be got back.",
    test: /\bforce[\s-]?push\w*|\brewrit\w* (?:the |git |commit )?history\b|\b(?:no|never|don'?t|dont) rebase\b|\bamend\w* (?:pushed |old )?commits?\b/i,
  },
  {
    name: "A branch for each change",
    rule: "Work on a branch for each feature or fix, never straight on main.",
    why: "Main always works, and each change can be looked at before it goes in.",
    test: /\bfeature branch(?:es)?\b|\b(?:separate|own|new) branch(?:es)?\b|\bbranch (?:for|per) (?:each|every)\b|\b(?:not|never|don'?t|dont) (?:work|commit|push)\w* (?:directly |straight )?(?:on|to|into) (?:main|master)\b/i,
    also: WORK,
  },
  {
    name: "Ask before committing",
    rule: "Don't commit until I've said the change is right.",
    why: "Nothing goes into the history you haven't seen.",
    test: new RegExp(
      String.raw`\b(?:ask|check with me) before (?:you )?commit\w*\b|\b${NOT}\s+commit\w* (?:anything )?(?:until|unless|before) i\b`,
      "i",
    ),
  },
  {
    name: "Tests first",
    rule: "Write the tests for a change before the code, and see them fail first.",
    why: "The tests say what was meant, not what was written.",
    test: /\btdd\b|\btest[\s-]driven\b|\btests? first\b|\bwrite (?:the )?tests? before\b/i,
  },
  {
    name: "Tests with every change",
    rule: "Add or update tests with every change, and run them all before each commit.",
    why: "Something that broke is found the moment it breaks.",
    test: /\b(?:write|add|include) tests? (?:for|with) (?:each|every|all)\b|\brun (?:the |all (?:the )?)?tests? before\b|\btests? (?:must|should|have to|need to) pass\b|\bunit tests\b|\btest coverage\b/i,
  },
  {
    name: "Format and lint",
    rule: "Run the formatter and the linter before each commit, and commit nothing they complain about.",
    why: "Diffs show changes, not spacing.",
    test: /\b(?:eslint|biome|ruff|rustfmt|gofmt|clippy|linter|linting|formatter)\b|\b(?:run|use|with) prettier\b|\bprettier (?:config|formatting|format)\b/i,
  },
  {
    name: "Ask before adding packages",
    rule: "Ask before adding a dependency, and say what it is for.",
    why: "Every package is code you now look after.",
    test: new RegExp(
      String.raw`\b(?:${NOT}\s+(?:\w+\s+){0,2}(?:add|install|pull in|use)\w*|ask (?:me )?before (?:adding|installing|using)|(?:as )?(?:minimal|fewer|few|less|too many|lots of))\s+(?:\w+\s+){0,2}(?:dependenc\w+|deps|packages|libraries|npm packages|crates)\b`,
      "i",
    ),
  },
  {
    name: "Keep secrets out of git",
    rule: "Never commit secrets: keys and tokens go in .env, which stays out of git, with a .env.example that lists their names only.",
    why: "A key in the history is a key anyone with the repo has.",
    test: /\b(?:secrets?|api[\s-]?keys?|credentials|access tokens?)\b.*\b(?:commit\w*|git|repo|github|push\w*|leak\w*)\b|\b(?:commit\w*|git|repo|github|push\w*|leak\w*)\b.*\b(?:secrets?|api[\s-]?keys?|credentials|access tokens?)\b|(?:^|\s)\.env\b/i,
  },
  {
    name: "Ask before anything risky",
    rule: "Ask before deleting files, changing data, or running anything that can't be undone.",
    why: "A mistake there can't be taken back.",
    test: /\b(?:ask|check with me|confirm with me) before (?:you )?(?:delet\w+ (?:any )?(?:files|folders|code)|running (?:any|anything|commands)|anything (?:destructive|risky))\b|\bdestructive (?:commands|changes|operations|actions)\b|\brm -rf\b/i,
  },
  {
    name: "Keep the docs up to date",
    rule: "Keep the docs true as you go: tick what's done in the roadmap, add a dated line to the progress log, and write down each decision with its reason.",
    why: "The next session starts from where this one stopped.",
    test: /\b(?:keep|update|maintain)\w* (?:the |all (?:the )?|its |their )?(?:docs|documentation|readme|roadmap|progress (?:log|file|notes)|progress\.md|changelog|decisions? log)\b|\b(?:docs|documentation) (?:up[\s-]to[\s-]date|in sync|current|updated)\b/i,
  },
  {
    name: "Package manager",
    rule: (m) =>
      `Use ${m[1]!.toLowerCase()} to install packages and run scripts, and no other package manager.`,
    why: "One lockfile, and installs that match.",
    test: /\b(?:use|using|with|only|prefer|stick to)\s+(pnpm|npm|bun|uv|poetry)\b/i,
  },
  {
    name: "Strict types",
    rule: "Use TypeScript in strict mode, with no `any` and no type assertions to get past an error.",
    why: "Mistakes show up when the code is written, not when it runs.",
    test: /\bstrict (?:mode|typescript|typing)\b|`any`|\b(?:the )?any type\b/i,
  },
  {
    name: "No emoji",
    rule: "No emoji in code, comments, commit messages or docs.",
    why: "They read as noise in a terminal and a diff.",
    test: new RegExp(
      String.raw`\b${NOT}\s+(?:\w+\s+){0,2}emojis?\b|\bemojis? (?:in|anywhere)\b`,
      "i",
    ),
    also: WORK,
  },
  {
    name: "Ask when unsure",
    rule: "When something is unclear, ask me rather than guess, and say what you assumed if you had to.",
    why: "A wrong guess built on costs more than a question.",
    test: /\b(?:don'?t|dont|never|not|stop|no) (?:guess\w*|assum\w+|mak\w+ (?:stuff|things|it) up|hallucinat\w*)\b|\bask (?:me )?(?:when|if) (?:you'?re|you are|it'?s|its|anything is|something is) (?:unsure|not sure|unclear)\b|\bask (?:me )?(?:rather than|instead of) guess\w*\b/i,
  },
  {
    name: "Only what was asked",
    rule: "Change only what the task needs: no reformatting, renaming or tidying of code you weren't asked to touch.",
    why: "Each change stays small enough to check.",
    test: /\bonly (?:change|touch|edit) what\b|\b(?:don'?t|dont|never) (?:change|touch|refactor|rewrite) (?:anything|stuff|code|things) (?:else|unrelated|i didn'?t ask)\b|\bunrelated changes\b|\bscope creep\b/i,
  },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The conventions a question asks for, as rules for AGENTS.md, in the order above. */
export function conventionsIn(question: string): IdeaSuggestion[] {
  return CONVENTIONS.flatMap((c) => {
    const m = question.match(c.test);
    // "Cocommit" and "feature branch" name git themselves; "co-author" alone could be a feature.
    if (!m || (c.also && !c.also.test(question) && !/commit|feature branch/i.test(m[0]))) return [];
    const what = typeof c.rule === "string" ? c.rule : c.rule(m, question);
    return [{ do: "rule" as const, name: c.name, what: cap(what), why: c.why, file: "AGENTS.md" }];
  });
}
