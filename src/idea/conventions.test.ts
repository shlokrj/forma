import { describe, expect, it } from "vitest";
import { conventionsIn } from "./conventions.js";

const names = (q: string) => conventionsIn(q).map((s) => s.name);

describe("conventions said in passing", () => {
  it("reads how the agent should work, however it is typed", () => {
    const said: [string, string[]][] = [
      [
        "i want to make sure the agents.md makes the agnets know to not cocommit",
        ["Commit as me alone"],
      ],
      ["no co-authored-by lines from claude", ["Commit as me alone"]],
      ["commits should use lwoercaee conventional style commits", ["Conventional commits"]],
      ["just commit for every feature completed", ["A commit per feature"]],
      ["dont push, i push myself", ["Never push"]],
      ["never force push or rewrite history", ["Keep history as it is"]],
      ["never commit directly to main", ["A branch for each change"]],
      ["feature branches please", ["A branch for each change"]],
      ["use pnpm", ["Package manager"]],
      ["do TDD please", ["Tests first"]],
      ["tests must pass before every commit", ["Tests with every change"]],
      ["run eslint before committing", ["Format and lint"]],
      ["don't add new dependencies without asking", ["Ask before adding packages"]],
      ["never commit api keys to the repo", ["Keep secrets out of git"]],
      ["keep the docs up to date", ["Keep the docs up to date"]],
      ["no `any` anywhere", ["Strict types"]],
      ["don't guess, ask me if you're unsure", ["Ask when unsure"]],
      ["the agent shouldn't use emojis in commits", ["No emoji"]],
    ];
    for (const [q, want] of said) expect(names(q), q).toEqual(want);
  });

  it("says lowercase only when asked", () => {
    expect(conventionsIn("lowercase conventional commits")[0]!.what).toContain(
      "lowercase conventional",
    );
    expect(conventionsIn("conventional commits")[0]!.what).not.toContain("lowercase");
    expect(conventionsIn("use bun")[0]!.what).toContain("Use bun");
  });

  it("leaves what is about the product alone", () => {
    for (const q of [
      "no push notifications",
      "don't push users to pay",
      "let people co-author a shopping list",
      "confirm before deleting a chore",
      "make the ui prettier",
      "a black theme",
      "store passwords safely",
      "each shop has its own branch",
      "a yarn stash tracker for knitters",
      "an emoji picker for reactions",
      "ask the user if they want to save",
      "don't use any trackers",
      "what should v1 leave out?",
    ])
      expect(names(q), q).toEqual([]);
  });
});
