import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import {
  connections,
  displayName,
  docRoute,
  entityRoute,
  featureWorkspace,
  impact,
  indexModel,
  timeline,
  type ModelIndex,
} from "./model";

let ix: ModelIndex;

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  ix = indexModel((await scan(root)).model);
});

describe("featureWorkspace", () => {
  it("gathers everything the docs say about authentication", () => {
    const ws = featureWorkspace(ix, "feature:authentication")!;
    expect(ws.feature.progress).toEqual({ done: 3, total: 5, of: "requirements" });
    expect(ws.requirements.map((r) => [r.requirement.name, r.requirement.status])).toEqual([
      ["Users can sign in with email and password", "done"],
      ["Passwords are hashed with argon2", "done"],
      ["Sessions are stored server-side", "done"],
      ["Users can reset a forgotten password", "open"],
      ["Rate-limit failed sign-in attempts", "open"],
    ]);

    const reset = ws.requirements[3]!;
    expect(reset.tasks.map((t) => [t.task.name, t.milestone?.name])).toEqual([
      ["Password reset", "v0.1: private alpha"],
    ]);
    expect(reset.mentionedIn.map((e) => e.name)).toEqual(["2026-11-20"]);

    expect(ws.tasks.map((t) => t.task.name)).toEqual(["Authentication (sign in, sessions)"]);
    expect(ws.milestones.map((m) => m.name)).toEqual(["v0.1: private alpha"]);
    expect(ws.designs.map((d) => d.name)).toEqual(["Login form"]);
    expect(ws.events.map((e) => [e.event.name, e.items.map((i) => i.text)])).toEqual([
      ["2026-11-20", ["Started on password reset."]],
    ]);
    expect(ws.docs.sort()).toEqual([
      "docs/architecture.md",
      "docs/design-system.md",
      "docs/progress.md",
      "docs/roadmap.md",
      "docs/spec.md",
    ]);
  });

  it("shows components a feature depends on, with the decisions behind them", () => {
    const ws = featureWorkspace(ix, "feature:notifications")!;
    expect(ws.components.map((c) => [c.component.name, c.evidence])).toEqual([
      ["Job queue", 'link "job queue"'],
    ]);
    expect(ws.tasks.map((t) => t.task.name)).toEqual(["Email notifications"]);
  });

  it("returns null for unknown ids and non-features", () => {
    expect(featureWorkspace(ix, "feature:nope")).toBeNull();
    expect(featureWorkspace(ix, "component:database")).toBeNull();
  });
});

describe("impact", () => {
  it("finds everything that would be affected by changing the database", () => {
    const { dependents, dependencies } = impact(ix, "component:database");
    expect(dependents.map((r) => [r.entity.name, r.depth])).toEqual([
      ["API server", 1],
      ["Web app", 2],
      ["Authentication", 2],
      ["Tasks", 2],
    ]);
    expect(dependencies.map((r) => r.entity.name)).toEqual(["use Postgres"]);
  });

  it("spreads a change to a decision through the components it decided", () => {
    const { dependents } = impact(ix, "decision:use-postgres");
    expect(dependents.map((r) => [r.entity.name, r.depth])).toEqual([
      ["Database", 1],
      ["API server", 2],
      ["Web app", 3],
      ["Authentication", 3],
      ["Tasks", 3],
    ]);
  });

  it("follows dependencies the other way", () => {
    const { dependencies } = impact(ix, "feature:notifications");
    expect(dependencies.map((r) => [r.entity.name, r.depth])).toEqual([
      ["Job queue", 1],
      ["Mailer", 2],
    ]);
  });
});

describe("timeline", () => {
  it("orders milestones and lists their tasks with what they track", () => {
    const t = timeline(ix);
    expect(t.milestones.map((m) => [m.milestone.name, m.tasks.length])).toEqual([
      ["v0.1: private alpha", 3],
      ["v0.2: beta", 3],
      ["v1.0", 1],
    ]);
    const first = t.milestones[0]!.tasks.map((x) => [x.task.name, x.tracks.map((e) => e.name)]);
    expect(first).toEqual([
      ["Authentication (sign in, sessions)", ["Authentication"]],
      ["Basic tasks", ["Tasks"]],
      ["Password reset", ["Users can reset a forgotten password"]],
    ]);
  });

  it("lists progress entries newest first with what they mention", () => {
    const t = timeline(ix);
    expect(t.events.map((e) => [e.event.attrs.date, e.mentions.map((m) => m.name)])).toEqual([
      ["2026-11-20", ["Database", "Users can reset a forgotten password"]],
      ["2026-11-10", []],
    ]);
    expect(t.events[0]!.items.map((i) => [i.item.text, i.mentions.map((m) => m.name)])).toEqual([
      ["Finished session storage in Postgres.", ["Database"]],
      ["Started on password reset.", ["Users can reset a forgotten password"]],
    ]);
  });
});

describe("connections", () => {
  it("groups direct relations under plain verbs", () => {
    const groups = connections(ix, "component:database");
    const byVerb = Object.fromEntries(
      groups.map((g) => [g.verb, g.items.map((c) => c.entity.name)]),
    );
    expect(byVerb["Used by"]).toEqual(["API server"]);
    expect(byVerb["Decided by"]).toEqual(["use Postgres"]);
    expect(byVerb["Mentioned in"]).toEqual(["2026-11-20"]);
  });
});

describe("displayName", () => {
  it("capitalizes names that start in lower case, but not ones like iOS", () => {
    const e = ix.byId.get("decision:use-postgres")!;
    expect(displayName(e)).toBe("Use Postgres");
    expect(displayName({ ...e, name: "iOS app" })).toBe("iOS app");
    expect(displayName({ ...e, name: "API server" })).toBe("API server");
    expect(displayName({ ...e, name: "v0.1: private alpha" })).toBe("v0.1: private alpha");
  });
});

describe("default views", () => {
  const e = (id: string) => ix.byId.get(id)!;

  it("sends each entity to the view that shows it best", () => {
    expect(entityRoute(ix, e("feature:authentication"))).toEqual({
      view: "features",
      entity: "feature:authentication",
    });
    // A requirement opens inside its feature.
    expect(entityRoute(ix, e("requirement:users-can-reset-a-forgotten-password"))).toEqual({
      view: "features",
      entity: "feature:authentication",
    });
    expect(entityRoute(ix, e("task:password-reset"))).toEqual({
      view: "timeline",
      entity: "task:password-reset",
    });
    expect(entityRoute(ix, e("decision:use-postgres"))?.view).toBe("architecture");
    expect(entityRoute(ix, e("event:2026-11-20"))?.view).toBe("timeline");
  });

  it("opens each kind of doc on its own view, starting from its main entity", () => {
    expect(docRoute(ix, "docs/spec.md", "spec")).toEqual({
      view: "features",
      entity: "feature:authentication",
    });
    expect(docRoute(ix, "docs/roadmap.md", "roadmap")).toEqual({
      view: "timeline",
      entity: "milestone:v0-1-private-alpha",
    });
    expect(docRoute(ix, "docs/architecture.md", "architecture")).toEqual({
      view: "architecture",
      entity: "component:web-app",
    });
    expect(docRoute(ix, "docs/adr/001-use-postgres.md", "adr")).toEqual({
      view: "architecture",
      entity: "decision:use-postgres",
    });
    expect(docRoute(ix, "README.md", "readme")).toBeNull();
  });
});
