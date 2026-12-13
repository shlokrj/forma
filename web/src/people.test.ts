import { describe, expect, it } from "vitest";
import type { History } from "./api";
import { isGroup, whoChanged, workers } from "./people";

const person = (name: string, commits: number, bot = false) => ({
  name,
  commits,
  first: "2026-11-01T00:00:00Z",
  last: "2026-11-20T00:00:00Z",
  ...(bot ? { bot: true } : {}),
});

const group: History = {
  commits: [],
  people: [
    person("Ana", 20),
    person("Ben", 12),
    person("dependabot[bot]", 9, true),
    person("Typo Fixer", 1),
  ],
  files: {
    "src/api.ts": [
      [1, 6],
      [0, 2],
      [2, 3],
    ],
    "docs/spec.md": [[0, 8]],
  },
  more: false,
};

describe("who did what", () => {
  it("counts people who made enough of it, without bots or a one-off fix", () => {
    expect(workers(group)).toEqual([0, 1]);
    expect(isGroup(group)).toBe(true);
    const solo = { ...group, people: [person("Ana", 30), person("Typo Fixer", 1)] };
    expect(isGroup(solo)).toBe(false);
    expect(isGroup(null)).toBe(false);
  });

  it("shares a set of files' changes out among the people who made them", () => {
    const who = whoChanged(group, ["src/api.ts", "docs/spec.md", "missing.ts"]);
    expect(who.map((s) => [s.person.name, s.changes, Math.round(s.share * 100)])).toEqual([
      ["Ana", 10, 63],
      ["Ben", 6, 38],
    ]);
  });
});
