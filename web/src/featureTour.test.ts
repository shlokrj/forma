import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import { indexFindings } from "./checks";
import { featureTour } from "./featureTour";
import { featureWorkspace, indexModel, type ModelIndex } from "./model";

let ix: ModelIndex;
let byEntity: ReturnType<typeof indexFindings>["byEntity"];

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  const result = await scan(root);
  ix = indexModel(result.model);
  byEntity = indexFindings(ix, result.verification.findings).byEntity;
});

const tourOf = (id: string) => featureTour(featureWorkspace(ix, id)!, (e) => byEntity.get(e));

describe("the tour of a feature", () => {
  it("goes from what it is to its requirements, the code, its design and its plan", () => {
    const steps = tourOf("feature:authentication");
    expect(steps.map((s) => s.title)).toEqual([
      "Authentication",
      "What it has to do",
      "Where the code builds it",
      "Where the docs and the code disagree",
      "What it looks like",
      "What it relies on",
      "Where it is on the plan",
      "The latest progress",
    ]);
    expect(steps[0]!.text).toMatch(/^Authentication is a feature, in progress\. 3 of 5/);
    expect(steps[1]!.text).toContain("Not yet: Users can reset a forgotten password");
    expect(steps[2]!.text).toContain("Forma matched 3 of 5 requirements to code");
    expect(steps[2]!.cite.every((a) => a.path === "src/auth/session.ts")).toBe(true);
    // Each line is cited once.
    const lines = steps[2]!.cite.map((a) => `${a.path}:${a.startLine}`);
    expect(new Set(lines).size).toBe(lines.length);
    expect(steps[3]!.text).toContain('says "24 hours"');
    expect(steps.map((s) => s.focus[0])).toEqual([
      "head",
      "req",
      "req",
      "alerts",
      "design",
      "deps",
      "plan",
      "log",
    ]);
  });

  it("leaves out what the docs don't say", () => {
    const steps = tourOf("feature:notifications");
    expect(steps.map((s) => s.title)).not.toContain("What it looks like");
    expect(steps.every((s) => s.text.length > 0)).toBe(true);
  });
});
