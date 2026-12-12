/**
 * Giving an idea form with no model: what it names outright decides the parts, the questions and
 * the files (decision 021). It repeats the user's words rather than guessing at new features.
 */
import { suggestFiles } from "./files.js";
import { findSignals, ruledOut, type Signal } from "./signals.js";
import { suggestByRules } from "./suggest.js";
import type { IdeaAnswer, IdeaFeature, IdeaForm, IdeaPart, IdeaQuestion } from "./types.js";

const FIRST = "What is the one thing the first version has to do well?";
const SURFACE = "Where will people use it?";
const ACCOUNTS = "Do people need an account?";

export function shapeByRules(text: string, answers: IdeaAnswer[] = []): IdeaForm {
  const all = [text, ...answers.map((a) => a.answer)].join("\n");
  const signals = findSignals(all);
  const out = ruledOut(all);
  // A short "yes" or "no" says nothing without its question.
  const account = answers.find((a) => a.ask === ACCOUNTS)?.answer;
  if (account && /^\s*no\b/i.test(account)) signals.delete("accounts");
  else if (account && /^\s*yes\b/i.test(account)) signals.add("accounts");

  const features = featuresIn(text);
  const answered = new Set(answers.filter((a) => a.answer.trim()).map((a) => a.ask));
  return {
    name: nameIn(text),
    summary: firstSentence(text),
    features,
    parts: partsFor(signals),
    questions: questionsFor(signals, out).filter((q) => !answered.has(q.ask)),
    files: suggestFiles(signals),
    suggestions: suggestByRules(all, features),
    by: null,
  };
}

/** "called Potluck", 'named "Tiny Gardens"' */
export function nameIn(text: string): string | null {
  const m = text.match(
    /\b(?:called|named)\s+(?:["“'‘]([^"”'’\n]{2,40})["”'’]|([A-Z][\w-]*(?:\s+[A-Z][\w-]*){0,3}))/,
  );
  return (m?.[1] ?? m?.[2])?.trim() ?? null;
}

function firstSentence(text: string): string {
  const line = text.trim().split(/\n+/)[0]!.trim();
  // "A web app for birdwatchers." says too little alone, so the next sentence comes with it.
  const s = line.match(/^.{48,}?[.!?](?=\s|$)/)?.[0] ?? line;
  if (s.length <= 220) return s;
  return `${s.slice(0, 220).replace(/\s+\S*$/, "")}…`;
}

const MAX_FEATURES = 8;

/** What the user lists: their bullets, or what follows "can", "lets people" and the like. */
export function featuresIn(text: string): IdeaFeature[] {
  const bullets = [...text.matchAll(/^\s*(?:[-*•]|\d+[.)])\s+(.+)$/gm)].map((m) => m[1]!);
  const phrases = bullets.length
    ? bullets
    : [
        ...text.matchAll(
          /\b(?:can|lets?\s+(?:you|me|us|them|people|users|\w+s)|allows?\s+\w+(?:\s+to)?|helps?\s+\w+(?:\s+to)?|able to)\s+([^.;:!?\n]+)/gi,
        ),
      ].flatMap((m) => m[1]!.split(/,\s*(?:and\s+|or\s+)?|\s+and\s+(?=[a-z]+\s)/i));
  const seen = new Set<string>();
  const features: IdeaFeature[] = [];
  for (const raw of phrases) {
    const [head, ...rest] = raw.split(/:\s+|\s+[–—-]\s+/);
    const name = clean(bullets.length ? head! : raw);
    const words = name.split(/\s+/).length;
    const key = name.toLowerCase();
    // "and it never deletes anything" is a limit, not something to do.
    if (!bullets.length && /^(it|they|never|not|no)\b/i.test(name)) continue;
    if (words < (bullets.length ? 1 : 2) || words > 12 || seen.has(key)) continue;
    seen.add(key);
    features.push({ name, what: bullets.length ? clean(rest.join(": ")) : "" });
    if (features.length === MAX_FEATURES) break;
  }
  return features;
}

const clean = (s: string) => {
  const t = s
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:and|or|then|also|to)\s+/i, "")
    .replace(/[\s.,;:]+$/, "")
    .trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** The usual parts of a project like this, named for what they are and not for a product. */
function partsFor(s: ReadonlySet<Signal>): IdeaPart[] {
  const has = (...any: Signal[]) => any.some((x) => s.has(x));
  if (has("library") && !has("web", "mobile", "desktop", "game")) {
    return [
      { name: "Public API", what: "What other developers call.", uses: ["Core"] },
      { name: "Core", what: "The work itself, with no outside dependencies if it can.", uses: [] },
      { name: "Examples", what: "Small programs that use it, run as tests.", uses: ["Public API"] },
    ];
  }
  const faces: [Signal, string, string][] = [
    ["web", "Web app", "The pages people use in a browser."],
    ["mobile", "Phone app", "The app people have on their phone."],
    ["desktop", "Desktop app", "The app people run on their computer."],
    ["game", "Game client", "Draws the game and takes the player's input."],
    ["extension", "Extension", "Runs inside the program it extends."],
    ["cli", "Command line tool", "The commands people type."],
    ["bot", "Bot", "Listens and replies where people already chat."],
  ];
  let front = faces.filter(([sig]) => s.has(sig));
  if (!front.length && !s.has("api")) front = [["web", "App", "What people see and use."]];
  const shared = has("accounts", "payments", "realtime", "ai", "api", "bot", "notify");
  const keeps = has("data", "accounts", "payments", "files", "realtime");
  const back = shared ? "Server" : front.length ? "Core" : "Server";

  const services: IdeaPart[] = [];
  if (keeps)
    services.push({
      name: shared ? "Database" : "Local storage",
      what: shared
        ? "Keeps everything that has to last."
        : "Keeps what people save, on their device.",
      uses: [],
    });
  if (s.has("accounts"))
    services.push({ name: "Sign-in", what: "Knows who someone is.", uses: ["Database"] });
  if (s.has("payments"))
    services.push({ name: "Payments", what: "An outside service that takes the money.", uses: [] });
  if (s.has("ai"))
    services.push({
      name: "Language model",
      what: "An outside model, called by the server.",
      uses: [],
    });
  if (s.has("notify"))
    services.push({
      name: "Notifications",
      what: "Sends reminders and messages on time.",
      uses: [],
    });
  // Without a server, files stay where they are.
  if (s.has("files") && shared)
    services.push({ name: "File storage", what: "Keeps uploaded files.", uses: [] });
  if (s.has("places"))
    services.push({ name: "Maps", what: "An outside service for maps and places.", uses: [] });

  return [
    ...front.map(([, name, what]) => ({ name, what, uses: [back] })),
    {
      name: back,
      what: shared
        ? "Holds the rules and talks to everything else."
        : "The rules, kept apart from the screen.",
      uses: services.map((p) => p.name),
    },
    ...services,
  ];
}

/** At most this many: a long list of questions is put off, not answered. */
const MAX_QUESTIONS = 6;

function questionsFor(s: ReadonlySet<Signal>, out: ReadonlySet<Signal>): IdeaQuestion[] {
  const has = (...any: Signal[]) => any.some((x) => s.has(x));
  const list: (IdeaQuestion | false)[] = [
    { ask: FIRST, why: "It becomes the first milestone; the rest can wait.", options: [] },
    !has("web", "mobile", "desktop", "cli", "extension", "bot", "game", "library", "api") && {
      ask: SURFACE,
      why: "It decides most of how it is built.",
      options: ["In the browser", "On a phone", "Desktop app", "Command line"],
    },
    !s.has("audience") && {
      ask: "Who is it for first?",
      why: "One exact group settles arguments about everything else.",
      options: ["Just me", "A few people I know", "Anyone"],
    },
    !has("accounts", "library", "cli") &&
      !out.has("accounts") && {
        ask: ACCOUNTS,
        why: "Accounts bring a server, sign-in and private information with them.",
        options: ["No, it stays on their device", "Yes, with an email", "Yes, with Google"],
      },
    s.has("sensitive") && {
      ask: "Who may see people's information, and where may it be kept?",
      why: "This kind of information often has rules of its own.",
      options: ["Only the person it is about", "People they choose"],
    },
    s.has("payments") && {
      ask: "What do people pay for, and when?",
      why: "One payment, a subscription and a cut of a sale are built differently.",
      options: ["Once", "Every month", "A cut of each sale"],
    },
    s.has("ai") && {
      ask: "What happens when the model gets it wrong?",
      why: "It decides whether someone checks its work before it counts.",
      options: ["The person checks first", "They can undo it", "It doesn't matter much"],
    },
    s.has("realtime") && {
      ask: "What happens when someone loses their connection?",
      why: "Working offline has to be planned from the start.",
      options: ["It waits until they are back", "It keeps working and catches up"],
    },
    !s.has("stack") && {
      ask: "Is there a language or framework you want to use?",
      why: "The agent should pick something you can read.",
      options: ["Let the agent choose"],
    },
    {
      ask: "What should it leave out, at least at first?",
      why: "Agents add what isn't ruled out.",
      options: [],
    },
  ];
  return list.filter((q): q is IdeaQuestion => Boolean(q)).slice(0, MAX_QUESTIONS);
}
