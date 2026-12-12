import { describe, expect, it } from "vitest";
import { buildPrompt } from "../../src/idea/brief";
import { shapeByRules } from "../../src/idea/rules";
import { promptChange } from "./promptDiff";

const idea = "A phone app for roommates to split chores";
const form = shapeByRules(idea);
const make = (picked: string[], answers: { ask: string; answer: string }[] = []) =>
  buildPrompt({ idea, form, picked, answers });

describe("promptChange", () => {
  const one = make(["docs/spec.md", "AGENTS.md"]);

  it("points at a file that was added", () => {
    const next = make(["docs/spec.md", "docs/roadmap.md", "AGENTS.md"]);
    const { at, fresh } = promptChange(one, next);
    expect(next.split("\n")[at]).toBe("### `docs/roadmap.md`");
    expect(fresh.size).toBeGreaterThan(5);
  });

  it("points at the first line when only the name changed", () => {
    const next = buildPrompt({
      idea,
      form: { ...form, name: "Fairshare" },
      picked: ["docs/spec.md", "AGENTS.md"],
    });
    expect(promptChange(one, next)).toEqual({ at: 0, fresh: new Set([0]) });
  });

  it("points at an answer", () => {
    const next = make(
      ["docs/spec.md", "AGENTS.md"],
      [{ ask: form.questions[0]!.ask, answer: "Reminders" }],
    );
    const { at } = promptChange(one, next);
    expect(
      next
        .split("\n")
        .slice(at, at + 3)
        .join("\n"),
    ).toContain("Reminders");
  });

  it("points at the gap a file leaves, with nothing new to mark", () => {
    const next = make(["docs/spec.md"]);
    const { at, fresh } = promptChange(make(["docs/spec.md", "docs/vision.md"]), next);
    expect(at).toBeGreaterThan(1);
    expect(fresh.size).toBeLessThan(6);
  });
});
