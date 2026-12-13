import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { historyOf, readHistory } from "./history.js";

let repo: string;

/** A small group project: three people (one with two emails), a bot, and a docs folder. */
beforeAll(async () => {
  repo = await mkdtemp(path.join(tmpdir(), "forma-hist-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "--quiet", "-b", "main");
  let day = 1;
  const commit = async (who: [string, string], files: Record<string, string>, msg: string) => {
    for (const [f, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(repo, f)), { recursive: true });
      await writeFile(path.join(repo, f), text);
    }
    git("add", "-A");
    const date = `2026-11-${String(day++).padStart(2, "0")}T12:00:00Z`;
    execFileSync("git", ["commit", "--quiet", "-m", msg], {
      cwd: repo,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: who[0],
        GIT_AUTHOR_EMAIL: who[1],
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: who[0],
        GIT_COMMITTER_EMAIL: who[1],
        GIT_COMMITTER_DATE: date,
      },
    });
  };
  const ana: [string, string] = ["Ana Diaz", "ana@school.edu"];
  const anaWeb: [string, string] = ["Ana Diaz", "1234+anadiaz@users.noreply.github.com"];
  const ben: [string, string] = ["ben", "ben@example.com"];
  const bot: [string, string] = [
    "dependabot[bot]",
    "49699333+dependabot[bot]@users.noreply.github.com",
  ];
  await commit(ana, { "README.md": "# Birds\n", "docs/spec.md": "# Spec\n" }, "Start");
  await commit(ben, { "server/api.ts": "export {}\n" }, "Add the API");
  await commit(ben, { "server/api.ts": "export const a = 1\n" }, "Routes");
  await commit(
    anaWeb,
    { "web/app.tsx": "export {}\n", "docs/spec.md": "# Spec\n\nMore\n" },
    "The page",
  );
  await commit(bot, { "package.json": "{}\n" }, "Bump a thing");
});

afterAll(() => rm(repo, { recursive: true, force: true }));

describe("a project's history", () => {
  it("lists commits, people by commits, and who changed each file", async () => {
    const h = (await readHistory({ type: "local", root: repo }))!;
    expect(h.commits.map((c) => c.subject)).toEqual([
      "Bump a thing",
      "The page",
      "Routes",
      "Add the API",
      "Start",
    ]);
    // Ana's two emails are one person, with the username her web commit gives away.
    const names = h.people.map((p) => [p.name, p.login ?? null, p.commits, !!p.bot]);
    expect(names).toEqual(
      expect.arrayContaining([
        ["Ana Diaz", "anadiaz", 2, false],
        ["ben", null, 2, false],
        ["dependabot[bot]", null, 1, true],
      ]),
    );
    const who = (f: string) => h.files[f]!.map(([p, n]) => [h.people[p]!.name, n]);
    expect(who("server/api.ts")).toEqual([["ben", 2]]);
    expect(who("docs/spec.md")).toEqual([["Ana Diaz", 2]]);
    expect(h.more).toBe(false);
  });

  it("reads a sub-folder with paths as a scan of it names them", async () => {
    const h = (await readHistory({ type: "local", root: path.join(repo, "server") }))!;
    expect(Object.keys(h.files)).toEqual(["api.ts"]);
  });

  it("clones a repo's history alone, and doesn't credit the oldest commit read with everything", async () => {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo }).toString().trim();
    const h = (await readHistory(
      { type: "github", url: "https://github.com/a/b", owner: "a", repo: "b", commit: head },
      { remoteUrl: `file://${repo}`, depth: 3 },
    ))!;
    expect(h.commits).toHaveLength(3);
    expect(h.more).toBe(true);
    // "Routes" is where the clone stops: it looks as if it added server/api.ts and everything.
    expect(h.files["README.md"]).toBeUndefined();
    expect(Object.keys(h.files).sort()).toEqual(["docs/spec.md", "package.json", "web/app.tsx"]);
  });

  it("is nothing for a folder that isn't in git", async () => {
    const plain = await mkdtemp(path.join(tmpdir(), "forma-plain-"));
    try {
      expect(await readHistory({ type: "local", root: plain })).toBeNull();
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });

  it("joins one person's commits by username, email or name", () => {
    const c = (name: string, email: string, sha: string) => ({
      sha: sha.repeat(40),
      name,
      email,
      at: "2026-11-01T00:00:00Z",
      subject: "x",
      files: [],
    });
    const h = historyOf([c("A", "a@x.com", "1"), c("Al", "a@x.com", "2"), c("B", "b@x.com", "3")], {
      logins: new Map([["b@x.com", "bee"]]),
    });
    expect(h.people.map((p) => [p.name, p.commits, p.login ?? null])).toEqual([
      ["A", 2, null],
      ["B", 1, "bee"],
    ]);
  });
});
