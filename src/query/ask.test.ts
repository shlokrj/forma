import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../scan.js";
import {
  ask,
  contextOf,
  findMentions,
  parseQuestion,
  suggest,
  type QueryContext,
} from "./index.js";

const medium = path.resolve(__dirname, "../../test/fixtures/medium");
let cx: QueryContext;

beforeAll(async () => {
  cx = contextOf(await scan(medium));
});

const read = (q: string) => {
  const p = parseQuestion(cx, q);
  return "reason" in p ? p.reason : p.query;
};

describe("findMentions", () => {
  it("finds names as phrases, whatever their case and endings", () => {
    expect(findMentions(cx, "what about the databases?")[0]?.target).toEqual({
      kind: "entity",
      id: "component:database",
    });
    expect(findMentions(cx, "is the API Server fine")[0]?.label).toBe("API server");
  });

  it("finds docs and source files, also by the end of their path", () => {
    expect(findMentions(cx, "what if I edit session.ts")[0]?.target).toEqual({
      kind: "code",
      path: "src/auth/session.ts",
    });
    expect(findMentions(cx, "tell me about docs/spec.md")[0]?.target).toEqual({
      kind: "doc",
      path: "docs/spec.md",
    });
  });

  it("does not read a word for a kind of thing as the entity of that name", () => {
    // "tasks" asks for tasks; "Tasks" and "in tasks" name the feature.
    expect(findMentions(cx, "which tasks are open")).toEqual([]);
    expect(findMentions(cx, "what is left in tasks")[0]?.label).toBe("Tasks");
    expect(findMentions(cx, "What is left in Tasks")[0]?.label).toBe("Tasks");
  });

  it("falls back to the name sharing most words with the question", () => {
    expect(findMentions(cx, "where is password hashing built?")[0]?.label).toBe(
      "Passwords are hashed with argon2",
    );
  });
});

describe("parseQuestion", () => {
  it("reads impact questions", () => {
    expect(read("What is affected if I change the database?")).toEqual({
      kind: "impact",
      target: { kind: "entity", id: "component:database" },
    });
    expect(read("who uses the job queue")).toMatchObject({ kind: "impact" });
    expect(read("what breaks if I change src/auth/session.ts")).toEqual({
      kind: "impact",
      target: { kind: "code", path: "src/auth/session.ts" },
    });
    expect(read("what breaks if I change it?")).toMatch(/^What would change\?/);
  });

  it("reads gap questions, within a feature or milestone", () => {
    expect(read("Which requirements aren't implemented?")).toEqual({
      kind: "gaps",
      type: "requirement",
    });
    expect(read("What's left in Authentication?")).toEqual({
      kind: "gaps",
      scope: "feature:authentication",
    });
    expect(read("which tasks are still missing for v0.2: beta")).toEqual({
      kind: "gaps",
      scope: "milestone:v0-2-beta",
      type: "task",
    });
  });

  it("reads lists by kind and status", () => {
    expect(read("Which features are in progress?")).toEqual({
      kind: "list",
      type: "feature",
      status: ["in-progress"],
    });
    expect(read("list decisions")).toEqual({ kind: "list", type: "decision" });
    // A milestone holds tasks, whatever their state.
    expect(read("What's planned in v0.2: beta?")).toEqual({
      kind: "list",
      type: "task",
      scope: "milestone:v0-2-beta",
    });
    // A numbered milestone answers to its number alone.
    expect(read("What's planned in v0.2?")).toEqual({
      kind: "list",
      type: "task",
      scope: "milestone:v0-2-beta",
    });
  });

  it("reads anything else that names something as a question about it", () => {
    expect(read("Tell me about the API server")).toEqual({
      kind: "about",
      target: { kind: "entity", id: "component:api-server" },
    });
    // "the Tasks feature" names the feature; it does not ask for features.
    expect(read("what's in the Tasks feature?")).toEqual({
      kind: "about",
      target: { kind: "entity", id: "feature:tasks" },
    });
  });

  it("does not read intent words inside a name", () => {
    // "Password reset" is a task, not a question about resetting.
    expect(read("tell me about password reset")).toEqual({
      kind: "about",
      target: { kind: "entity", id: "task:password-reset" },
    });
  });
});

describe("ask", () => {
  it("answers with what it read the question as", () => {
    const a = ask(cx, "What is affected if I change the database?");
    expect(a).toMatchObject({
      understood: "What changing Database affects",
      summary: expect.stringMatching(/^Changing Database affects/),
    });
  });

  it("answers about a doc, its links and its discrepancies", () => {
    const a = ask(cx, "what does docs/spec.md say");
    if ("error" in a) throw new Error(a.error);
    expect(a.summary).toMatch(/defines 12 items of the project model\. 2 docs link to it\./);
    expect(a.groups.map((g) => g.id)).toEqual(["defined", "alerts", "linked-from", "links-to"]);
  });

  it("answers about a source file with the doc lines tied to it", () => {
    const a = ask(cx, "tell me about src/auth/session.ts");
    if ("error" in a) throw new Error(a.error);
    expect(a.summary).toMatch(/^src\/auth\/session\.ts is tied to \d+ doc statements/);
  });

  it("does not repeat the milestone a list is about on each of its items", () => {
    const a = ask(cx, "What's planned in v0.2?");
    if ("error" in a) throw new Error(a.error);
    const details = a.groups.flatMap((g) => g.items.map((i) => i.why));
    expect(details.length).toBeGreaterThan(0);
    expect(details.join(" ")).not.toMatch(/Planned in v0\.2/);
  });

  it("suggests questions from the project's own names when it cannot read one", () => {
    const a = ask(cx, "hello there");
    expect(a).toMatchObject({ error: expect.any(String) });
    expect(suggest(cx)).toContain("What is affected if I change “API server”?");
    // A name in quotes is read as the name.
    expect(read("What is affected if I change “Database”?")).toEqual({
      kind: "impact",
      target: { kind: "entity", id: "component:database" },
    });
    expect(suggest(cx)).toContain("Which requirements aren't implemented?");
    // The next milestone not yet done, by its short label.
    expect(suggest(cx)).toContain("What's planned in v0.1?");
  });
});
