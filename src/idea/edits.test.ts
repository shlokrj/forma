import { describe, expect, it } from "vitest";
import {
  addedKey,
  applyEdits,
  followed,
  follows,
  hasEdits,
  keyed,
  NO_EDITS,
  withEdit,
} from "./edits.js";
import type { IdeaForm, IdeaPart, IdeaSuggestion } from "./types.js";

const part = (name: string, ...uses: string[]): IdeaPart => ({ name, what: `${name} job`, uses });
const form: IdeaForm = {
  name: "Lend",
  summary: "Lending books.",
  features: [
    { name: "Lend a book", what: "" },
    { name: "Remind", what: "" },
  ],
  parts: [part("App", "Server"), part("Server", "Database"), part("Database")],
  questions: [],
  files: [],
  by: null,
};
const parts = (edits: Record<string, IdeaPart | null>, on = form) =>
  applyEdits(on, { features: {}, parts: edits }).parts.map((p) => [p.name, ...p.uses]);

describe("changing an idea's form by hand", () => {
  it("leaves a form nobody changed alone", () => {
    expect(applyEdits(form, NO_EDITS)).toBe(form);
    expect(hasEdits(NO_EDITS)).toBe(false);
  });

  it("follows a renamed part wherever it is used", () => {
    expect(parts({ Server: part("API", "Database") })).toEqual([
      ["App", "API"],
      ["API", "Database"],
      ["Database"],
    ]);
  });

  it("drops a part and the arrows to it", () => {
    expect(parts({ Server: null })).toEqual([["App"], ["Database"]]);
  });

  it("adds a part, which others can use and which can be renamed after", () => {
    const key = addedKey({ "+1": null });
    expect(key).toBe("+2");
    const edits = { App: part("App", "Server", key), [key]: part("Mailer", "Database") };
    expect(parts(edits)).toEqual([
      ["App", "Server", "Mailer"],
      ["Server", "Database"],
      ["Database"],
      ["Mailer", "Database"],
    ]);
    expect(parts(withEdit(edits, key, part("Post")))[0]).toEqual(["App", "Server", "Post"]);
    expect(withEdit(edits, key, null)).toEqual({ App: edits.App });
  });

  it("keeps the changes when the idea is shaped again", () => {
    const next = { ...form, parts: [part("App", "Server"), part("Server"), part("Mailer")] };
    expect(parts({ Database: null, Server: part("API") }, next)).toEqual([
      ["App", "API"],
      ["API"],
      ["Mailer"],
    ]);
    // What the user added is there once when the new reading finds it too.
    expect(parts({ "+1": part("mailer") }, next).map((p) => p[0])).toEqual([
      "App",
      "Server",
      "mailer",
    ]);
    // And what they changed stays when the new reading has lost it.
    expect(parts({ Database: part("Books") }, next).at(-1)).toEqual(["Books"]);
  });

  it("changes features and the name the same way", () => {
    const edits = { name: "Shelf", features: { Remind: null, "+1": { name: "Scan", what: "" } } };
    const out = applyEdits(form, { ...edits, parts: {} });
    expect(out.name).toBe("Shelf");
    expect(out.features.map((f) => f.name)).toEqual(["Lend a book", "Scan"]);
    expect(keyed(form.features, edits.features).map((f) => f.key)).toEqual(["Lend a book", "+1"]);
    expect(applyEdits(form, { name: "", features: {}, parts: {} }).name).toBeNull();
  });
});

describe("taking up a suggestion", () => {
  const take = (s: IdeaSuggestion, on: boolean, edits = NO_EDITS) => followed(form, edits, s, on);
  const names = (edits = NO_EDITS) => applyEdits(form, edits).features.map((f) => f.name);

  it("adds a feature, and takes it back without a trace", () => {
    const s: IdeaSuggestion = { do: "add", name: "Undo", what: "Put it back.", why: "" };
    expect(follows(form, s)).toBe(false);
    const on = take(s, true);
    expect(names(on)).toEqual(["Lend a book", "Remind", "Undo"]);
    expect(follows(applyEdits(form, on), s)).toBe(true);
    // Twice is once.
    expect(take(s, true, on)).toBe(on);
    expect(hasEdits(take(s, false, on))).toBe(false);
  });

  it("leaves out one of its own, and puts it back as it was", () => {
    const s: IdeaSuggestion = { do: "drop", name: "Remind", what: "", why: "It can wait." };
    const on = take(s, true);
    expect(names(on)).toEqual(["Lend a book"]);
    expect(follows(applyEdits(form, on), s)).toBe(true);
    expect(hasEdits(take(s, false, on))).toBe(false);
  });

  it("leaves out one the user added or renamed", () => {
    const edits = {
      ...NO_EDITS,
      features: { "+1": { name: "Undo", what: "Back." }, Remind: { name: "Nudge", what: "" } },
    };
    const s = (name: string, what = ""): IdeaSuggestion => ({ do: "drop", name, what, why: "" });
    const gone = take(s("Nudge"), true, take(s("Undo", "Back."), true, edits));
    expect(names(gone)).toEqual(["Lend a book"]);
    expect(names(take(s("Undo", "Back."), false, gone))).toEqual(["Lend a book", "Undo"]);
  });

  it("writes a rule down in the file named, and takes it back", () => {
    const s: IdeaSuggestion = {
      do: "rule",
      name: "No co-authors",
      what: "Commit as the user alone.",
      why: "",
      file: "AGENTS.md",
    };
    expect(follows(form, s)).toBe(false);
    const on = take(s, true);
    expect(applyEdits(form, on).rules).toEqual([
      { name: "No co-authors", text: "Commit as the user alone.", file: "AGENTS.md" },
    ]);
    expect(follows(applyEdits(form, on), s)).toBe(true);
    expect(hasEdits(on)).toBe(true);
    expect(hasEdits(take(s, false, on))).toBe(false);
  });

  it("names the project, and takes the name back", () => {
    const s: IdeaSuggestion = { do: "name", name: "Name", what: "Shelf", why: "" };
    const on = take(s, true);
    expect(applyEdits(form, on).name).toBe("Shelf");
    expect(follows(applyEdits(form, on), s)).toBe(true);
    expect(hasEdits(take(s, false, on))).toBe(false);
  });
});
