import { describe, expect, it } from "vitest";
import { quantitiesIn, settingKey, windowAt } from "./claims.js";
import { docConflicts } from "./docs.js";
import { concepts } from "./text.js";
import type { Claim } from "./types.js";

const q = (text: string) => quantitiesIn(text).map(({ index: _i, ...rest }) => rest);

describe("concepts", () => {
  it("folds identifiers and prose about one setting into the same concepts", () => {
    expect(concepts("Session expiry")).toEqual(["session", "lifetime"]);
    expect(concepts("SESSION_TTL_SECONDS")).toEqual(["session", "lifetime"]);
    expect(concepts("Sessions live in Postgres and expire after")).toEqual(
      expect.arrayContaining(["session", "lifetime"]),
    );
    expect(concepts("Max login retries")).toEqual(["max", "login", "attempt"]);
    expect(concepts("maxAge")).toEqual(["lifetime"]);
    expect(concepts("sign-in attempts")).toEqual(["login", "attempt"]);
    expect(concepts("sign up")).toEqual(["signup"]);
  });
});

describe("quantitiesIn", () => {
  it("reads amounts with units", () => {
    expect(q("Sessions expire after **7 days**.")).toEqual([
      { value: 604800, dim: "time", raw: "7 days" },
    ]);
    expect(q("a 24h window")).toEqual([{ value: 86400, dim: "time", raw: "24 h" }]);
    expect(q("expires in seven days")).toMatchObject([{ value: 604800, dim: "time" }]);
    expect(q("up to 10 MB")).toMatchObject([{ value: 10 * 1024 ** 2, dim: "size" }]);
    expect(q("50% of users")).toMatchObject([{ value: 50, dim: "percent" }]);
  });

  it("reads counts of things, with what they count", () => {
    expect(q("Lock the account after 5 failed attempts")).toEqual([
      { value: 5, dim: "count", raw: "5 failed attempts", noun: "attempt" },
    ]);
    expect(q("at least 1,000 members")).toMatchObject([{ value: 1000, noun: "member" }]);
  });

  it("leaves versions, dates, ids and loose words alone", () => {
    expect(q("version 1.2.3 on 2026-12-07, see #12, v2 and spec 007")).toEqual([]);
    expect(q("everyone's favourite")).toEqual([]);
    expect(q("one s")).toEqual([]);
    expect(q("the 3 of us")).toEqual([]);
  });
});

describe("windowAt", () => {
  it("keeps the words near an amount, inside its clause", () => {
    const s =
      "FR-002: A thing MUST have a name of 1 to 255 characters, and a note of up to 2,000 characters";
    expect(windowAt(s, s.indexOf("2,000"), "2,000 characters".length)).toBe(
      "and a note of up to …",
    );
  });
});

describe("settingKey", () => {
  it("recognizes setting names", () => {
    expect(settingKey("SESSION_LIFETIME")).toBe("SESSION_LIFETIME");
    expect(settingKey("`auth.password_timeout`")).toBe("auth.password_timeout");
    expect(settingKey("maxAge")).toBe("maxAge");
    expect(settingKey("Session expiry")).toBeUndefined();
    expect(settingKey("Timeout")).toBeUndefined();
  });
});

const claim = (over: Partial<Claim> & { subject: string; value: number }): Claim => {
  const { subject, value, ...rest } = over;
  return {
    id: `claim:${subject}:${value}`,
    subject,
    text: `${subject}: ${value}`,
    quantity: { value, dim: "time", raw: `${value} seconds` },
    concepts: concepts(subject),
    anchor: { path: "docs/a.md", startLine: value, endLine: value },
    ...rest,
  };
};

describe("docConflicts", () => {
  it("flags two docs that give one setting different amounts", () => {
    const found = docConflicts([
      claim({ subject: "Session expiry", value: 86400, group: "t1" }),
      claim({
        subject: "Sessions live in Postgres and expire after",
        value: 604800,
        anchor: { path: "docs/b.md", startLine: 3, endLine: 3 },
      }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "value-vs-docs", status: "contradicted" });
  });

  it("does not flag agreeing amounts or different settings", () => {
    expect(
      docConflicts([
        claim({ subject: "Session expiry", value: 86400 }),
        claim({ subject: "Sessions expire after", value: 86400.0001 }),
        claim({ subject: "Password reset link expiry", value: 3600 }),
      ]),
    ).toEqual([]);
  });

  it("keeps rows of one table, separate feature folders and named settings apart", () => {
    const pair = (a: Partial<Claim>, b: Partial<Claim>) =>
      docConflicts([
        claim({ subject: "Session expiry", value: 60, group: "t1", ...a }),
        claim({ subject: "Session expiry time", value: 120, ...b }),
      ]);
    expect(pair({}, {})).toHaveLength(1);
    expect(pair({ group: "t" }, { group: "t" })).toEqual([]);
    expect(pair({ scope: "specs/001-a" }, { scope: "specs/002-b" })).toEqual([]);
    expect(pair({ scope: "specs/001-a" }, {})).toHaveLength(1);
    expect(pair({ key: "SESSION_TTL" }, { key: "SESSION_IDLE_TTL" })).toEqual([]);
  });

  it("does not compare records of different days", () => {
    const at = (path: string) => ({ anchor: { path, startLine: 3, endLine: 3 } });
    const pair = (a: string, b: string) =>
      docConflicts([
        claim({ subject: "Session expiry", value: 60, group: "t1", ...at(a) }),
        claim({ subject: "Session expiry", value: 120, ...at(b) }),
      ]);
    expect(pair("obs/run-2026-08-23.md", "obs/run-2026-10-14.md")).toEqual([]);
    expect(pair("runs/2026-08-23/report.md", "runs/2026-10-14/report.md")).toEqual([]);
    // The same day, or a dated record against a living doc, still disagree.
    expect(pair("obs/run-2026-08-23.md", "obs/notes-2026-08-23.md")).toHaveLength(1);
    expect(pair("obs/run-2026-08-23.md", "docs/spec.md")).toHaveLength(1);
  });

  it("needs two shared words between two sentences", () => {
    const prose = (subject: string, value: number, line: number) =>
      claim({ subject, value, anchor: { path: "docs/c.md", startLine: line, endLine: line } });
    expect(
      docConflicts([prose("A file can be up to", 10, 1), prose("The file can be up to", 512, 2)]),
    ).toEqual([]);
  });
});
