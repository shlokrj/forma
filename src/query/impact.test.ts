import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../scan.js";
import { impact, queryContext, type Answer, type QueryContext } from "./index.js";

const medium = path.resolve(__dirname, "../../test/fixtures/medium");
let cx: QueryContext;

beforeAll(async () => {
  const r = await scan(medium);
  cx = queryContext({
    model: r.model,
    verification: r.verification,
    graph: r.graph,
    codePaths: r.code.paths,
  });
});

const labels = (a: Answer, group: string) =>
  a.groups.find((g) => g.id === group)?.items.map((i) => i.label) ?? [];

describe("impact", () => {
  it("follows what uses a component, saying why", () => {
    const a = impact(cx, { kind: "entity", id: "component:database" });
    expect(labels(a, "component")).toEqual(["API server", "Web app"]);
    expect(labels(a, "feature")).toEqual(["Authentication", "Tasks"]);
    const web = a.groups.find((g) => g.id === "component")!.items[1]!;
    expect(web.why).toBe("Uses API server, which uses Database.");
    expect(web.depth).toBe(2);
    // Something that uses Database is affected; the requirements of what uses it are not.
    expect(labels(a, "requirement")).toEqual([]);
    expect(labels(a, "task")).toEqual(["Authentication (sign in, sessions)", "Basic tasks"]);
    expect(labels(a, "event")).toEqual(["2026-11-20"]);
    expect(a.summary).toMatch(/^Changing Database affects 2 features, 2 components/);
  });

  it("reaches a feature's requirements, the tasks that track them and their milestones", () => {
    const a = impact(cx, { kind: "entity", id: "feature:authentication" });
    expect(labels(a, "requirement")).toHaveLength(5);
    expect(labels(a, "task")).toContain("Password reset");
    expect(labels(a, "milestone")).toEqual(["v0.1: private alpha"]);
    // Siblings are not affected: changing Authentication does not reach Tasks.
    expect(labels(a, "feature")).toEqual([]);
    expect(labels(a, "code")).toEqual(["src/auth/session.ts"]);
  });

  it("goes up from a requirement to its feature, but not back down to its siblings", () => {
    const a = impact(cx, { kind: "entity", id: "requirement:passwords-are-hashed-with-argon2" });
    expect(labels(a, "feature")).toEqual(["Authentication"]);
    expect(a.groups.find((g) => g.id === "feature")!.items[0]!.why).toBe(
      "Includes Passwords are hashed with argon2.",
    );
    expect(labels(a, "requirement")).toEqual([]);
  });

  it("cites a doc line for every item", () => {
    for (const id of ["component:database", "decision:use-postgres", "feature:tasks"]) {
      const a = impact(cx, { kind: "entity", id });
      for (const item of a.groups.flatMap((g) => g.items))
        expect(item.cite.length).toBeGreaterThan(0);
    }
  });

  it("highlights what was reached and the relations it was reached by", () => {
    const a = impact(cx, { kind: "entity", id: "component:api-server" });
    expect(a.highlight.entities).toContain("component:api-server");
    expect(a.highlight.entities).toContain("component:web-app");
    const used = cx.model.relations.filter((r) => a.highlight.relations.includes(r.id));
    expect(used.map((r) => `${r.source} ${r.type} ${r.target}`)).toContain(
      "component:web-app depends_on component:api-server",
    );
  });

  it("starts from the statements matched to a source file", () => {
    const a = impact(cx, { kind: "code", path: "src/auth/session.ts" });
    expect(labels(a, "changed")).toContain("Passwords are hashed with argon2");
    // A stated value marks its doc line, but does not change the component it sits under.
    expect(labels(a, "component")).toEqual([]);
    expect(labels(a, "docs")).toContain("docs/spec.md");
  });

  it("starts from what a doc defines, and lists the docs that link to it", () => {
    const a = impact(cx, { kind: "doc", path: "docs/adr/001-use-postgres.md" });
    expect(labels(a, "changed")).toEqual(["Use Postgres"]);
    expect(labels(a, "component")).toContain("Database");
    const readme = a.groups
      .find((g) => g.id === "docs")!
      .items.find((i) => i.label === "README.md");
    expect(readme?.why).toBe("Links to it.");
  });

  it("says so when the target is not known", () => {
    expect(impact(cx, { kind: "entity", id: "component:nope" }).summary).toBe(
      "component:nope is not in the project model.",
    );
    expect(impact(cx, { kind: "code", path: "src/db.ts" }).summary).toMatch(
      /^No doc statement was matched to src\/db.ts/,
    );
  });
});
