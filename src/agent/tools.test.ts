import { describe, expect, it } from "vitest";
import type { History } from "../ingest/history.js";
import { historyTool } from "./tools.js";

const person = (name: string, login: string, commits: number) =>
  ({
    name,
    login,
    emails: [],
    commits,
    first: "2026-01-01",
    last: "2026-03-01",
    bot: false,
  }) as unknown as History["people"][number];

const h = {
  commits: [
    { sha: "aaaaaaa1", at: "2026-03-01T00:00:00Z", by: 0, subject: "add the map", files: 2 },
    { sha: "bbbbbbb2", at: "2026-02-01T00:00:00Z", by: 1, subject: "fix login", files: 1 },
    { sha: "ccccccc3", at: "2026-01-01T00:00:00Z", by: 0, subject: "start", files: 3 },
  ],
  people: [person("shlok", "shlokrj", 2), person("Mihir Kaushal", "mihirk", 1)],
  files: { "src/map.ts": [[0, 2]], "src/login.ts": [[1, 1]] },
  more: false,
} as unknown as History;

describe("historyTool", () => {
  it("ranks people by commits, with their usernames as given", () => {
    const out = historyTool(h, "", "", "");
    expect(out).toContain("Ranked by commits, most first");
    expect(out).toMatch(/1\. shlok \(@shlokrj\): 2 commits \(67%\)/);
    expect(out).toMatch(/2\. Mihir Kaushal \(@mihirk\): 1 commits/);
  });

  it("says where one person ranks", () => {
    expect(historyTool(h, "mihir", "", "")).toContain("ranked 2 of 2 by commits");
  });
});
