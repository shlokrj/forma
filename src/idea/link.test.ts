import { describe, expect, it } from "vitest";
import { makeHandoff } from "./handoff.js";
import { codeIn, decodeIdea, encodeIdea, ideaLink } from "./link.js";
import { shapeByRules } from "./rules.js";

const text = "A phone app called Fairshare for roommates to split chores. People swap turns.";
const idea = makeHandoff({
  text,
  form: shapeByRules(text),
  answers: [{ ask: "Who is it for?", answer: "Roommates" }],
  choices: { "docs/security.md": false },
});

describe("an idea in a link", () => {
  it("comes back whole, and fits in a link that is pleasant to paste", async () => {
    const code = await encodeIdea(idea);
    expect(code).toMatch(/^[\w-]+$/);
    expect(code.length).toBeLessThan(6000);
    expect(await decodeIdea(code)).toEqual(idea);
  });

  it("turns away what isn't an idea", async () => {
    expect(await decodeIdea("")).toHaveProperty("error");
    expect(await decodeIdea("not-a-real-code")).toHaveProperty("error");
    expect(await decodeIdea("a b")).toHaveProperty("error");
  });

  it("finds the code in a link, or takes a bare one", async () => {
    const code = await encodeIdea(idea);
    const link = ideaLink("https://forma.example/", code);
    expect(link).toBe(`https://forma.example/#/idea/shared?d=${code}`);
    expect(codeIn(link)).toBe(code);
    expect(codeIn(`  ${code}\n`)).toBe(code);
    expect(codeIn("https://forma.example/#/overview")).toBeNull();
  });
});
