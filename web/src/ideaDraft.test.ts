import { describe, expect, it } from "vitest";
import { shapeByRules } from "../../src/idea/rules";
import {
  answerTo,
  draftName,
  newDraft,
  pickedFiles,
  questionsToShow,
  readDraft,
  shapedText,
  signature,
  withAnswer,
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

  it("goes back to the text it was made from when an edit is left", () => {
    const draft = { ...newDraft("edited"), shapedFrom: signature("the idea", []) };
    expect(shapedText(draft)).toBe("the idea");
    expect(shapedText({ ...draft, shapedFrom: "" })).toBe("edited");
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
