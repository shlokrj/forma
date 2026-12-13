import { describe, expect, it } from "vitest";
import { homeAnswer, HOME_SUGGESTIONS } from "./homeAmro";

describe("homeAnswer", () => {
  it("offers a repo link a place in the project box", () => {
    const a = homeAnswer("https://github.com/shlokrj/forma");
    expect(a.put).toEqual({ door: "project", value: "https://github.com/shlokrj/forma" });
  });

  it("takes words that are not a question as an idea", () => {
    const a = homeAnswer("an app for roommates to split chores fairly");
    expect(a.put?.door).toBe("idea");
  });

  it("answers a question rather than taking it as an idea", () => {
    const a = homeAnswer("how do I open a project from github");
    expect(a.put).toBeUndefined();
    expect(a.text).toMatch(/GitHub link/);
  });

  it("answers each suggestion with something of its own", () => {
    const texts = HOME_SUGGESTIONS.map((q) => homeAnswer(q).text);
    expect(new Set(texts).size).toBe(texts.length);
    expect(homeAnswer("Do I need an AI model?").text).toMatch(/without a model/);
    expect(homeAnswer("What is Forma for?").text).toMatch(/takes form/);
  });

  it("says who Amro is", () => {
    expect(homeAnswer("who are you?").text).toMatch(/I'm Amro/);
  });

  it("says what it can do with anything else", () => {
    expect(homeAnswer("hm").text).toMatch(/how Forma works/);
  });
});
