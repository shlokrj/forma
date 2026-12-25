import { describe, expect, it } from "vitest";
import type { ScanResult } from "../scan.js";
import { ideaInDocs, makeHandoff } from "./handoff.js";
import type { IdeaForm } from "./types.js";

const form: IdeaForm = {
  name: null,
  by: null,
  summary: "Chores, shared.",
  features: [
    { name: "Add a chore", what: "" },
    { name: "Swap turns", what: "" },
  ],
  parts: [
    { name: "Phone app", what: "", uses: ["Server"] },
    { name: "Server", what: "", uses: [] },
    { name: "Database", what: "", uses: [] },
  ],
  questions: [],
  files: [],
};

const scanWith = (entities: { type: string; name: string; aliases?: string[] }[]) =>
  ({
    model: {
      entities: entities.map((e, i) => ({ id: `${e.type}:${i}`, aliases: [], ...e })),
      relations: [],
      tokens: [],
    },
  }) as unknown as ScanResult;

describe("the idea, as the docs draw it", () => {
  it("finds each part and feature by its words, and what the docs add", () => {
    const got = ideaInDocs(
      makeHandoff({ text: "x", form }),
      scanWith([
        { type: "component", name: "API server" },
        { type: "component", name: "Phone app" },
        { type: "component", name: "Push notifications" },
        { type: "feature", name: "Add a chore" },
      ]),
    );
    expect(got.parts).toEqual([
      { name: "Phone app", in: "Phone app" },
      { name: "Server", in: "API server" },
      { name: "Database", in: null },
    ]);
    expect(got.features).toEqual([
      { name: "Add a chore", in: "Add a chore" },
      { name: "Swap turns", in: null },
    ]);
    expect(got.more).toEqual({ parts: ["Push notifications"], features: [] });
  });

  it("never guesses by meaning", () => {
    const got = ideaInDocs(
      makeHandoff({ text: "x", form }),
      scanWith([{ type: "component", name: "Postgres" }]),
    );
    expect(got.parts.find((p) => p.name === "Database")!.in).toBeNull();
  });
});
