import { describe, expect, it } from "vitest";
import { shapeByRules } from "../../src/idea/rules";
import {
  answerTo,
  EMPTY_DRAFT,
  pickedFiles,
  questionsToShow,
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
    const draft = { ...EMPTY_DRAFT, text: "edited", shapedFrom: signature("the idea", []) };
    expect(shapedText(draft)).toBe("the idea");
    expect(shapedText({ ...draft, shapedFrom: "" })).toBe("edited");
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
