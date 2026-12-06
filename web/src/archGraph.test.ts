import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import { architectureGraph, layoutArchitecture, UNCONNECTED_LABEL } from "./archGraph";
import { indexModel, type ModelIndex } from "./model";

let ix: ModelIndex;

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  ix = indexModel((await scan(root)).model);
});

describe("architectureGraph", () => {
  it("takes components, design components, decisions and the features that use them", () => {
    const g = architectureGraph(ix);
    expect(g.entities.map((e) => e.id).sort()).toEqual([
      "component:api-server",
      "component:database",
      "component:job-queue",
      "component:mailer",
      "component:web-app",
      "decision:use-postgres",
      "feature:authentication",
      "feature:notifications",
      "feature:tasks",
      "ui-component:button",
      "ui-component:login-form",
    ]);
    expect(g.relations.map((r) => `${r.source} ${r.type} ${r.target}`)).toContain(
      "component:database decided_by decision:use-postgres",
    );
    // Mentions from progress entries are not architecture.
    expect(g.relations.every((r) => r.type !== "mentions")).toBe(true);
  });
});

describe("layoutArchitecture", () => {
  it("flows dependencies left to right and puts unconnected entities below", () => {
    const { nodes, edges } = layoutArchitecture(architectureGraph(ix));
    const at = (id: string) => nodes.find((n) => n.id === id)!.position;
    expect(at("component:web-app").x).toBeLessThan(at("component:api-server").x);
    expect(at("component:api-server").x).toBeLessThan(at("component:database").x);

    const label = nodes.find((n) => n.type === "label")!;
    expect(label.data).toEqual({ text: UNCONNECTED_LABEL });
    expect(at("ui-component:button").y).toBeGreaterThan(label.position.y);
    expect(edges).toHaveLength(9);
  });

  it("hides entity types and the arrows that touch them", () => {
    const { nodes, edges } = layoutArchitecture(architectureGraph(ix), new Set(["decision"]));
    expect(nodes.some((n) => n.id === "decision:use-postgres")).toBe(false);
    expect(edges.some((e) => e.target === "decision:use-postgres")).toBe(false);
  });
});
