import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import { indexModel, timeline, type Timeline } from "./model";
import { LOG_STOP, timelineTour } from "./timelineTour";

let t: Timeline;

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  t = timeline(indexModel((await scan(root)).model));
});

describe("the tour of the timeline", () => {
  it("goes from where the plan stands to what is next and the latest progress", () => {
    const steps = timelineTour(t);
    expect(steps.map((s) => s.title)).toEqual([
      "Where the plan stands",
      "What is being worked on",
      "What comes after",
      "The latest progress",
    ]);
    expect(steps[0]!.text).toBe(
      "The roadmap has 3 milestones: 1 in progress and 2 not started. 2 of 7 tasks are ticked. " +
        "The progress log has 2 entries, the latest from 2026-11-20.",
    );
    expect(steps[0]!.focus).toHaveLength(3);
    expect(steps[1]!.text).toBe(
      "2 of 3 tasks in v0.1: private alpha are done. Left: Password reset. " +
        "It works on Authentication and Tasks.",
    );
    expect(steps[1]!.focus).toEqual(["milestone:v0-1-private-alpha"]);
    expect(steps[2]!.text).toBe("Then come v0.2: beta (3 tasks) and v1.0 (1 task).");
    expect(steps[3]!.focus).toEqual([LOG_STOP]);
    expect(steps[3]!.quote?.text).toBe("Finished session storage in Postgres.");
    expect(steps[3]!.text).toContain("Before that: 2026-11-10.");
    // Every stop says where it comes from.
    expect(steps.every((s) => s.cite.length > 0)).toBe(true);
  });

  it("calls finished milestones done and leaves out what isn't there", () => {
    const finished = t.milestones.map((m) => ({
      ...m,
      milestone: { ...m.milestone, status: "done" as const },
    }));
    const steps = timelineTour({ milestones: finished, events: [] });
    expect(steps.map((s) => s.title)).toEqual(["Where the plan stands", "What is done"]);
    expect(steps[0]!.text).toBe("The roadmap has 3 milestones. 2 of 7 tasks are ticked.");
    expect(steps[1]!.text).toMatch(/^v0\.1: private alpha, v0\.2: beta and v1\.0 are done/);
    expect(timelineTour({ milestones: [], events: [] })).toEqual([]);
  });
});
