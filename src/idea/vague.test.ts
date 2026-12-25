import { describe, expect, it } from "vitest";
import { vagueQuestions, withVague } from "./vague.js";
import { shapeByRules } from "./rules.js";

describe("what is still vague", () => {
  it("asks about the words the idea leans on, quoting them", () => {
    const qs = vagueQuestions("A fast, secure app that reminds roommates whose turn it is.");
    expect(qs.map((q) => q.ask)).toEqual([
      "What has to be fast, and how fast?",
      "What must stay private, and from whom?",
      "How should it reach people?",
    ]);
    expect(qs[0]!.why).toMatch(/^You wrote “fast”\./);
    expect(qs[2]!.why).toMatch(/“reminds”/);
  });

  it("leaves a word the idea pins down, and whole words only", () => {
    expect(vagueQuestions("It sends push notifications to roommates.")).toEqual([]);
    expect(vagueQuestions("Fairshare, said the roommates, splits chores.")).toEqual([]);
  });

  it("never asks again what is asked or answered", () => {
    const text = "A fast app.";
    const [q] = vagueQuestions(text);
    expect(vagueQuestions(text, [q!])).toEqual([]);
    expect(vagueQuestions(text, [], [{ ask: q!.ask, answer: "Opening it" }])).toEqual([]);
  });

  it("comes after the idea's own questions", () => {
    const text = "A simple app for roommates to split chores, shared with friends.";
    const form = withVague(shapeByRules(text), text);
    const asks = form.questions.map((q) => q.ask);
    expect(asks.slice(-2)).toEqual([
      "Simple for whom, doing what?",
      "Who can see what someone shares?",
    ]);
    expect(asks.length).toBe(shapeByRules(text).questions.length + 2);
  });
});
