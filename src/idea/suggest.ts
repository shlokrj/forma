/**
 * What is worth adding to an idea, by rules: things projects like it tend to miss. Used when no
 * model read the idea, and for ideas from before there were suggestions. Pure, so the page can.
 */
import { findSignals, type Signal } from "./signals.js";
import type { IdeaFeature, IdeaSuggestion } from "./types.js";

/** At most this many: a few to weigh, not a backlog. */
export const MAX_SUGGESTIONS = 4;

/** Each with what calls for it, the most particular first; "any" is worth asking of everything. */
const LIST: { when: Signal[] | "any"; name: string; what: string; why: string }[] = [
  {
    when: ["ai"],
    name: "Correct the model",
    what: "Change an answer the model got wrong.",
    why: "It will be wrong sometimes, and people need a way on.",
  },
  {
    when: ["sensitive"],
    name: "Delete my information",
    what: "Remove everything kept about someone, for good.",
    why: "People trust it with more when they can take it back.",
  },
  {
    when: ["payments"],
    name: "See past payments",
    what: "A list of what was paid, when and for what.",
    why: "It is the first thing people look for when a charge surprises them.",
  },
  {
    when: ["cli"],
    name: "Show what it would do",
    what: "Run it without changing anything, and list the changes.",
    why: "People try a new command more freely when it can't do harm.",
  },
  {
    when: ["notify"],
    name: "Choose when it reminds you",
    what: "Set the time, or turn reminders off.",
    why: "Reminders at the wrong moment get turned off for good.",
  },
  {
    when: ["game"],
    name: "Pick up where you left off",
    what: "Keep the game as it was when someone closes it.",
    why: "It changes how the game's state is kept, so it is easier from the start.",
  },
  {
    when: ["realtime"],
    name: "Keep working offline",
    what: "Keep changes until there is a connection, then send them.",
    why: "It is hard to add once everything expects to be online.",
  },
  {
    when: ["accounts"],
    name: "Try it without an account",
    what: "Use the main part before signing up.",
    why: "People see what it is for before they give an email.",
  },
  {
    when: ["library"],
    name: "Examples that run",
    what: "A few small programs that use it.",
    why: "Most people read an example before the reference.",
  },
  {
    when: ["data", "files"],
    name: "Undo",
    what: "Put back the last thing changed or deleted.",
    why: "It saves asking “are you sure?” every time.",
  },
  {
    when: ["data", "places"],
    name: "Take it with you",
    what: "Export everything as a file.",
    why: "It shows what the data really is, and no one feels locked in.",
  },
  {
    when: "any",
    name: "Start from an example",
    what: "Something already filled in, to look around in.",
    why: "An empty first screen doesn't show what it is for.",
  },
  {
    when: "any",
    name: "Say what went wrong",
    what: "A plain message with what to do next, for each thing that can fail.",
    why: "Agents leave this out unless it is asked for.",
  },
  {
    when: "any",
    name: "Use it by keyboard",
    what: "Reach everything without a mouse.",
    why: "It costs little now and a lot later.",
  },
  {
    when: "any",
    name: "Send feedback",
    what: "A way to say what is missing, from inside it.",
    why: "The first people to use it will know what to build next.",
  },
];

export function suggestByRules(text: string, has: readonly IdeaFeature[]): IdeaSuggestion[] {
  const signals = findSignals(text);
  const names = new Set(has.map((f) => f.name.toLowerCase()));
  return LIST.filter((s) => s.when === "any" || s.when.some((w) => signals.has(w)))
    .filter((s) => !names.has(s.name.toLowerCase()))
    .slice(0, MAX_SUGGESTIONS)
    .map(({ name, what, why }) => ({ do: "add", name, what, why }));
}
