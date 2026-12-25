/**
 * What is still vague (phase 9): words an idea leans on but never pins down ("fast", "users",
 * "notifications"), each turned into a question that quotes the word. Rules only, from the idea's
 * own words; a word the idea already pins down ("push notifications") is left alone.
 */
import type { IdeaAnswer, IdeaForm, IdeaQuestion } from "./types.js";

interface Vague {
  /** The words, as a pattern matched on word boundaries. */
  words: RegExp;
  /** When the idea says this too, the word is pinned down already. */
  pinned?: RegExp;
  ask: string;
  why: string;
  options: string[];
}

const RULES: Vague[] = [
  {
    words: /\b(fast|quick(?:ly)?|instant(?:ly)?|real[- ]?time|snappy)\b/i,
    pinned: /\b\d+\s*(ms|milliseconds?|seconds?)\b/i,
    ask: "What has to be fast, and how fast?",
    why: "Fast to open, fast to update between people and fast with a lot of data are built differently.",
    options: ["Opening it", "Seeing others' changes at once", "Handling a lot of data"],
  },
  {
    words: /\b(secure|security|safe|safely|private|privacy)\b/i,
    ask: "What must stay private, and from whom?",
    why: "It decides who can see what, and what is stored at all.",
    options: ["Everything, from everyone else", "Some things, from other users", "Nothing special"],
  },
  {
    words: /\b(notif(?:y|ies|ications?)|remind(?:s|ers?)?|alerts?|pings?)\b/i,
    pinned: /\b(push|e-?mail|sms|text message|in[- ]app)\b/i,
    ask: "How should it reach people?",
    why: "A push notification, an email and a note in the app each need different parts.",
    options: ["Push notification", "Email", "Only inside the app"],
  },
  {
    words: /\b(simple|easy|intuitive|user[- ]friendly|seamless)\b/i,
    ask: "Simple for whom, doing what?",
    why: "Everything is meant to be easy; saying for whom and what decides what gets left out.",
    options: ["Someone new to it, the first time", "Someone using it every day"],
  },
  {
    words: /\b(smart|ai|intelligent|automatic(?:ally)?|automated?)\b/i,
    ask: "What does it decide on its own, and what does the person decide?",
    why: "It sets what a model or a rule may do without asking.",
    options: ["It suggests, the person decides", "It acts, the person can undo"],
  },
  {
    words: /\b(sync(?:s|ed|ing)?|across devices|everywhere)\b/i,
    pinned: /\boffline\b/i,
    ask: "Does it need to work without a connection?",
    why: "Working offline and catching up later has to be planned from the start.",
    options: ["No, it needs a connection", "Yes, and it catches up later"],
  },
  {
    words: /\b(share|sharing|social|friends|community)\b/i,
    ask: "Who can see what someone shares?",
    why: "Sharing with chosen people, a group or everyone needs different rules.",
    options: ["People they choose", "Everyone in a group", "Anyone"],
  },
  {
    words: /\b(scal(?:e|able|es)|lots of|millions|thousands)\b/i,
    pinned: /\b\d[\d,.]*\s*(k\b|users|people)/i,
    ask: "How many people at once, at first?",
    why: "Building for many before there are many is the slowest way to start.",
    options: ["A handful", "Hundreds", "Thousands or more"],
  },
  {
    words: /\b(cheap|free|affordable|monetiz(?:e|ation)|premium)\b/i,
    ask: "Who pays, and for what?",
    why: "Free, a one-off payment and a subscription each change what has to be built.",
    options: ["Nobody, it's free", "People pay once", "A monthly plan"],
  },
];

/** At most this many: they come after the questions every idea is asked. */
const MAX_VAGUE = 3;

/** The vague words in an idea, as questions quoting them, not already asked or answered. */
export function vagueQuestions(
  text: string,
  asked: readonly IdeaQuestion[] = [],
  answers: readonly IdeaAnswer[] = [],
): IdeaQuestion[] {
  const done = new Set([...asked.map((q) => q.ask), ...answers.map((a) => a.ask)]);
  const out: IdeaQuestion[] = [];
  for (const r of RULES) {
    const word = text.match(r.words)?.[0];
    if (!word || (r.pinned && r.pinned.test(text)) || done.has(r.ask)) continue;
    out.push({ ask: r.ask, why: `You wrote “${word}”. ${r.why}`, options: r.options });
    if (out.length === MAX_VAGUE) break;
  }
  return out;
}

/** The form with the idea's vague words asked about after its own questions. */
export function withVague(
  form: IdeaForm,
  text: string,
  answers: readonly IdeaAnswer[] = [],
): IdeaForm {
  const more = vagueQuestions(text, form.questions, answers);
  return more.length ? { ...form, questions: [...form.questions, ...more] } : form;
}
