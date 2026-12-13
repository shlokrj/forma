import { isRepo } from "./components/OpenProject";

/**
 * Amro on the front page (decision 032): there is no project or idea yet, so it answers about
 * Forma itself, from what is written here, without a model. Words that are already an idea or a
 * repo link are offered a place in the box above, rather than an answer.
 */
export interface HomeAnswer {
  text: string;
  /** Put the words in one side of the box. */
  put?: { door: "idea" | "project"; value: string };
}

const ASKING = /^(what|how|why|who|where|when|which|can|could|do|does|is|are|will|should|tell)\b/i;

const TOPICS: { when: RegExp; text: string }[] = [
  {
    when: /\b(amro|who are you|your name|you do)\b/i,
    text: "I'm Amro, Forma's helper: whichever model the site has, under one name. In a project I explain what's on your screen with the lines it comes from. On an idea I suggest what to add or leave out. Here I can tell you how Forma works.",
  },
  {
    when: /\b(key|model|gemini|groq|openrouter|ollama|ai|llm)\b/i,
    text: "A project opens without a model: Forma's rules read the usual ways docs are written. With a model, I read docs written any other way, give ideas their form, and answer questions in your own words. Behind me can be Gemini, Groq, OpenRouter or Ollama, and when one is busy I ask another.",
  },
  {
    when: /\b(no docs|without docs|docs? (were|was) deleted|empty)\b/i,
    text: "If a repo has no docs, Forma says so and can write you a prompt that has your coding agent write them.",
  },
  {
    when: /\b(private|local|folder|my computer|offline)\b/i,
    text: "Here, Forma opens public GitHub repos, and your private ones once you sign in to GitHub from the project box. Run it on your own computer and it opens folders there too.",
  },
  {
    when: /\b(who|team|group|people|contribut\w*|versions?|history|older|earlier)\b/i,
    text: "In a group project, Forma shows who made what from the repo's commits: each person's share, and who changed each part and feature. The overview also opens the repo as it was at any recent commit.",
  },
  {
    when: /\b(repo|project|github|open|link|commit)\b/i,
    text: "Choose “I have a project” and paste a GitHub link: a repo, a folder in it, or a single commit. Forma reads its Markdown docs and draws them: features, architecture, a timeline, and the places the docs and the code disagree.",
  },
  {
    when: /\b(idea|start|begin|make|build|new)\b/i,
    text: "Choose “I have an idea” and write a sentence or two about what you want to make. Forma shows what it's made of, asks what you haven't decided, and gives you one prompt for your coding agent to write the docs.",
  },
  {
    when: /\b(prompt|agent|claude|cursor)\b/i,
    text: "From an idea, Forma writes one prompt for your coding agent (Claude Code, Cursor or any other) to write the docs. Open the result in Forma to see it drawn.",
  },
  {
    when: /\b(forma|this|site|app|here|work|about|for)\b/i,
    text: "Forma is where an idea for a project takes form, and where you can see the form of a project you already have. Write down what you want to make, or open a repo, and Forma shows you the shape of it.",
  },
];

/** What Amro says on the front page to `words`. */
export function homeAnswer(words: string): HomeAnswer {
  const text = words.trim();
  if (isRepo(text))
    return {
      text: "That's a repo. I can put it in the project box, ready to open.",
      put: { door: "project", value: text },
    };
  const asked = text.endsWith("?") || ASKING.test(text);
  if (!asked && text.split(/\s+/).length >= 6)
    return {
      text: "That sounds like an idea. I can put it in the idea box, and Forma will give it form.",
      put: { door: "idea", value: text },
    };
  const topic = TOPICS.find((t) => t.when.test(text));
  if (topic) return { text: topic.text };
  return {
    text: "Here I can tell you how Forma works. Open a project or start an idea, and I can tell you about that too.",
  };
}

export const HOME_SUGGESTIONS = [
  "What is Forma for?",
  "How do I open a project?",
  "Do I need an AI model?",
];
