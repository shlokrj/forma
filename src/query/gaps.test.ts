import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../scan.js";
import { gaps, queryContext, type Answer, type QueryContext } from "./index.js";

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

describe("gaps", () => {
  it("lists requirements that are not done or only partly in the code", () => {
    const a = gaps(cx);
    expect(labels(a, "open")).toEqual([
      "Users can reset a forgotten password",
      "Rate-limit failed sign-in attempts",
      "Drag tasks between columns",
      "Due-date reminders by email",
    ]);
    expect(labels(a, "partial")).toContain("Users can sign in with email and password");
    expect(a.summary).toBe(
      "Of 9 requirements, 4 are not done yet and 2 are partly in the code. 3 seem built.",
    );
    // A partial match cites the code it found.
    const signIn = a.groups.find((g) => g.id === "partial")!.items[0]!;
    expect(signIn.cite.map((c) => c.path)).toContain("src/auth/session.ts");
  });

  it("narrows to a feature", () => {
    const a = gaps(cx, { scope: "feature:authentication" });
    expect(labels(a, "open")).toEqual([
      "Users can reset a forgotten password",
      "Rate-limit failed sign-in attempts",
    ]);
    expect(a.summary).toMatch(/^Of 5 requirements in Authentication,/);
    expect(a.focus).toEqual([{ kind: "entity", id: "feature:authentication" }]);
  });

  it("lists a milestone's tasks", () => {
    const a = gaps(cx, { scope: "milestone:v0-2-beta" });
    expect(labels(a, "open")).toEqual([
      "Board view with drag and drop",
      "Email notifications",
      "Due-date reminders",
    ]);
    expect(a.groups[0]!.items[2]!.why).toBe("Not ticked off. Tracks Due-date reminders by email.");
  });

  it("lists done work that matches no code", () => {
    const local = {
      ...cx,
      verification: {
        ...cx.verification,
        unmatched: ["requirement:sessions-are-stored-server-side"],
      },
      findings: new Map(
        [...cx.findings].filter(([id]) => id !== "requirement:sessions-are-stored-server-side"),
      ),
    };
    const a = gaps(local, { scope: "feature:authentication" });
    expect(labels(a, "no-code")).toEqual(["Sessions are stored server-side"]);
    expect(a.groups.find((g) => g.id === "no-code")!.items[0]!.why).toBe(
      "Ticked off in Authentication, but no source file shares its words.",
    );
  });
});
