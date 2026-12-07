import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import type { Finding } from "./api";
import { byDoc, checkGroups, featureOf, indexFindings, isAlert } from "./checks";
import { indexModel, type ModelIndex } from "./model";

let ix: ModelIndex;
let findings: Finding[];

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  const result = await scan(root);
  ix = indexModel(result.model);
  findings = result.verification.findings;
});

describe("checkGroups", () => {
  it("lists discrepancies first, then what the code confirms", () => {
    expect(checkGroups(findings).map((g) => [g.id, g.findings.length])).toEqual([
      ["code-values", 1],
      ["doc-values", 1],
      ["stale-mentions", 1],
      ["confirmed-values", 2],
    ]);
  });

  it("orders findings by doc and line", () => {
    const confirmed = checkGroups(findings).find((g) => g.id === "confirmed-values")!;
    expect(
      byDoc(confirmed.findings).map(([doc, fs]) => [doc, fs.map((f) => f.claim.anchor.startLine)]),
    ).toEqual([
      ["docs/architecture.md", [21]],
      ["docs/spec.md", [24]],
    ]);
  });
});

describe("indexFindings", () => {
  it("finds the feature of requirements and tasks", () => {
    expect(featureOf(ix, "feature:authentication")).toBe("feature:authentication");
    const req = ix.model.entities.find((e) => e.name === "Passwords are hashed with argon2")!;
    expect(featureOf(ix, req.id)).toBe("feature:authentication");
  });

  it("puts the session expiry contradiction on the authentication feature", () => {
    const fi = indexFindings(ix, findings);
    expect(fi.alerts.every(isAlert)).toBe(true);
    expect(fi.alertsByFeature.get("feature:authentication")?.map((f) => f.status)).toEqual([
      "contradicted",
    ]);
    // The spec's table row has both checks; the contradiction comes first.
    expect(fi.valuesByLine.get("docs/spec.md:23")?.map((f) => f.kind)).toEqual(["value-vs-code"]);
    expect(fi.valuesByLine.get("docs/architecture.md:21")?.map((f) => f.status)).toEqual([
      "contradicted",
      "verified",
    ]);
  });

  it("marks each requirement with its most important finding", () => {
    const fi = indexFindings(ix, findings);
    const req = ix.model.entities.find((e) => e.name === "Passwords are hashed with argon2")!;
    expect(fi.byEntity.get(req.id)?.[0]).toMatchObject({
      status: "verified",
      evidence: [{ label: "hashPassword" }],
    });
  });
});
