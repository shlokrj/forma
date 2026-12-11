import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import { indexModel, type ModelIndex } from "./model";
import { placeIn } from "./place";

let ix: ModelIndex;

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  ix = indexModel((await scan(root)).model);
});

describe("keeping your place between views", () => {
  it("keeps a feature when the next view shows it", () => {
    expect(placeIn(ix, "feature:authentication", "architecture")).toBe("feature:authentication");
  });

  it("goes to the nearest thing the next view shows", () => {
    // A component's page in Features is the feature that relies on it.
    expect(placeIn(ix, "component:database", "features")).toBe("feature:authentication");
    // A feature on the timeline is the roadmap task that tracks it.
    expect(placeIn(ix, "feature:notifications", "timeline")).toBe("task:email-notifications");
    // A milestone in Features is a feature one of its tasks tracks.
    expect(placeIn(ix, "milestone:v0-2-beta", "features")).toBe("feature:notifications");
  });

  it("has nothing to carry into views without a selection, or from nothing", () => {
    expect(placeIn(ix, "feature:authentication", "docs")).toBeNull();
    expect(placeIn(ix, "feature:authentication", "checks")).toBeNull();
    expect(placeIn(ix, null, "features")).toBeNull();
    expect(placeIn(ix, "group:not-an-entity", "features")).toBeNull();
  });
});
