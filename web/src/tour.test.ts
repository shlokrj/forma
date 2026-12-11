import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import { architectureGraph, type ArchGraph } from "./archGraph";
import { indexModel } from "./model";
import { architectureTour, type TourStep } from "./tour";

let graph: ArchGraph;
let steps: TourStep[];

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  graph = architectureGraph(indexModel((await scan(root)).model));
  steps = architectureTour(graph);
});

describe("architectureTour", () => {
  it("starts with the big picture, then follows what uses what from where nothing points in", () => {
    expect(steps.map((s) => s.title)).toEqual([
      "The big picture",
      "Web app",
      "API server",
      "Database",
      "Job queue",
      "What the features rely on",
      "Not connected yet",
    ]);
    expect(steps[0]!.text).toBe(
      "The docs describe 5 components, 2 design components and 1 decision, and 3 features that rely on them. Read the map left to right: an arrow points from something to what it uses.",
    );
    expect(steps[1]!.text).toBe(
      "Nothing else in the docs uses Web app, so start here. Web app uses API server.",
    );
    expect(steps[2]!.text).toBe("API server uses Database and Job queue.");
    expect(steps[3]!.text).toBe("Database follows the decision Use Postgres.");
  });

  it("lights each stop and animates the arrows it follows", () => {
    const api = steps.find((s) => s.title === "API server")!;
    expect(api.focus).toEqual([
      "component:api-server",
      "component:database",
      "component:job-queue",
    ]);
    const rels = graph.relations.filter((r) => api.flow.includes(r.id));
    expect(rels.map((r) => r.target).sort()).toEqual(["component:database", "component:job-queue"]);
  });

  it("quotes and cites the docs", () => {
    const api = steps.find((s) => s.title === "API server")!;
    expect(api.quote?.anchor.path).toBe("docs/architecture.md");
    expect(api.cite[0]).toMatchObject({ path: "docs/architecture.md", startLine: 17 });
    const features = steps.find((s) => s.id === "features")!;
    expect(features.text).toContain(
      "Authentication is designed with Login form and uses API server. Tasks uses API server.",
    );
  });

  it("names what nothing connects to", () => {
    expect(steps.at(-1)!.text).toBe(
      "Button is described, but no doc says what it uses or what uses it.",
    );
  });

  it("has no tour without an architecture", () => {
    expect(architectureTour({ entities: [], relations: [] })).toEqual([]);
  });
});

describe("tour citations", () => {
  it("cites each line once", () => {
    for (const s of steps) {
      const keys = s.cite.map((a) => `${a.path}:${a.startLine}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
