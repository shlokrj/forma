import { describe, expect, it, vi } from "vitest";
import { shapeByRules } from "../../src/idea/rules";
import {
  addDrafts,
  loadDrafts,
  saveDraft,
  answerTo,
  draftName,
  newDraft,
  pickedFiles,
  questionsToShow,
  readDraft,
  shelveChat,
  MAX_CHATS,
  signature,
  withAnswer,
  withFolderAnswers,
} from "./ideaDraft";

const form = shapeByRules("Something to keep track of the books I lend");

describe("an idea being worked on", () => {
  it("keeps the user's choice of files over Forma's", () => {
    const picked = pickedFiles(form, { "docs/vision.md": false, "README.md": true });
    expect(picked).not.toContain("docs/vision.md");
    expect(picked).toContain("README.md");
    expect(picked).toContain("docs/spec.md");
  });

  it("keeps answered questions in sight after shaping again", () => {
    const ask = form.questions[0]!.ask;
    const answers = withAnswer([], ask, "Remind me");
    const next = { ...form, questions: form.questions.slice(1) };
    expect(questionsToShow(next, answers).map((q) => q.ask)).toEqual(
      form.questions.map((q) => q.ask),
    );
    expect(answerTo(withAnswer(answers, ask, "Other"), ask)).toBe("Other");
  });

  it("is named by its name, or by how it starts", () => {
    const draft = newDraft("An app for lending books. It reminds people.");
    expect(draftName(draft)).toBe("An app for lending books");
    expect(draftName({ ...draft, form: { ...form, name: "Lend" } })).toBe("Lend");
    expect(draftName({ ...draft, form, edits: { name: "Shelf", features: {}, parts: {} } })).toBe(
      "Shelf",
    );
    expect(draftName(newDraft("word ".repeat(40))).length).toBeLessThanOrEqual(61);
  });

  it("reads back what was stored, and refuses what isn't an idea", () => {
    const draft = { ...newDraft("An app"), form };
    expect(readDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
    expect(readDraft({ text: "An app", form: { files: 3 } })?.form).toBeNull();
    const { edits: _none, turns: _neither, ...before } = draft;
    expect(readDraft(before)).toEqual(draft);
    const turn = {
      question: "Why?",
      answer: "So.",
      suggestions: [],
      by: { provider: "G", model: "m" },
    };
    expect(readDraft({ ...draft, turns: [turn, null, { question: "x" }] })?.turns).toEqual([turn]);
    for (const bad of [null, 3, {}, { text: "  " }]) expect(readDraft(bad)).toBeNull();
  });

  it("is out of date only when something that counts has changed", () => {
    const answers = withAnswer([], "Who?", "Me");
    expect(signature(" an idea ", withAnswer(answers, "Why?", "  "))).toBe(
      signature("an idea", answers),
    );
    expect(signature("an idea", withAnswer(answers, "Why?", "Fun"))).not.toBe(
      signature("an idea", answers),
    );
  });
});

describe("a copy of ideas", () => {
  it("adds the ones that are new and leaves the rest as they are", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
    });
    vi.stubGlobal("window", new EventTarget());
    const here = { ...newDraft("an app for walks"), id: "a" };
    saveDraft(here);
    const copy = [
      { ...here, text: "changed since" },
      { ...newDraft("an app for birds"), id: "b" },
      { nothing: true },
    ];
    expect(addDrafts(copy)).toBe(1);
    expect(loadDrafts().map((d) => d.text)).toEqual(["an app for walks", "an app for birds"]);
    expect(addDrafts("not a list")).toBe(0);
    vi.unstubAllGlobals();
  });
});

describe("chats about an idea", () => {
  const turn = (question: string) => ({
    question,
    answer: "So.",
    suggestions: [],
    by: { provider: "G", model: "m" },
  });

  it("puts the chat with the earlier ones, newest first, and opens one again", () => {
    const old = { at: 1, turns: [turn("Old?")] };
    const shelved = shelveChat({ turns: [turn("Now?")], chats: [old] });
    expect(shelved.turns).toEqual([]);
    expect(shelved.chats!.map((c) => c.turns[0]!.question)).toEqual(["Now?", "Old?"]);
    const back = shelveChat(shelved, shelved.chats![1]!);
    expect(back.turns).toEqual(old.turns);
    expect(back.chats!.map((c) => c.turns[0]!.question)).toEqual(["Now?"]);
  });

  it("keeps nothing for an empty chat, and only so many", () => {
    expect(shelveChat({ turns: [], chats: [] }).chats).toEqual([]);
    const many = Array.from({ length: MAX_CHATS }, (_, i) => ({ at: i, turns: [turn(`${i}?`)] }));
    expect(shelveChat({ turns: [turn("New?")], chats: many }).chats).toHaveLength(MAX_CHATS);
  });
});

describe("answers the agent settled in the folder", () => {
  it("adds what isn't answered here and never writes over what is", () => {
    const mine = withAnswer(withAnswer([], "Who?", "Me"), "When?", "  ");
    const next = withFolderAnswers(mine, [
      { ask: "Who?", answer: "The agent's guess" },
      { ask: "When?", answer: "Weekly" },
      { ask: "Where?", answer: "" },
    ]);
    expect(answerTo(next, "Who?")).toBe("Me");
    expect(answerTo(next, "When?")).toBe("Weekly");
    expect(answerTo(next, "Where?")).toBe("");
  });

  it("is the same answers when there is nothing new, so the page doesn't change", () => {
    const mine = withAnswer([], "Who?", "Me");
    expect(withFolderAnswers(mine, [{ ask: "Who?", answer: "Me" }])).toBe(mine);
  });
});
