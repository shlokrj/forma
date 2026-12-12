import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestGithub, parseGithubUrl } from "./github.js";
import { ingest } from "./index.js";

describe("parseGithubUrl", () => {
  it.each([
    ["https://github.com/acme/docs", { owner: "acme", repo: "docs" }],
    ["https://github.com/acme/docs.git", { owner: "acme", repo: "docs" }],
    ["github.com/acme/docs/", { owner: "acme", repo: "docs" }],
    ["http://www.github.com/acme/docs?tab=readme", { owner: "acme", repo: "docs" }],
    ["git@github.com:acme/docs.git", { owner: "acme", repo: "docs" }],
    ["github:acme/docs#v1.2", { owner: "acme", repo: "docs", ref: "v1.2" }],
    [
      "https://github.com/acme/docs/tree/main/docs/specs",
      { owner: "acme", repo: "docs", ref: "main", subpath: "docs/specs" },
    ],
    [
      "https://github.com/acme/docs/commit/9da2d20f260b2d539cc5f7aa774694256399106e",
      { owner: "acme", repo: "docs", ref: "9da2d20f260b2d539cc5f7aa774694256399106e" },
    ],
    ["https://github.com/acme/docs/commits/main", { owner: "acme", repo: "docs", ref: "main" }],
    [
      "https://github.com/acme/docs/tree/main#feature/x",
      { owner: "acme", repo: "docs", ref: "feature/x" },
    ],
  ])("%s", (input, expected) => {
    expect(parseGithubUrl(input)).toEqual(expected);
  });

  it.each([
    "./docs",
    "/Users/me/repo",
    "https://gitlab.com/acme/docs",
    "https://github.com/acme",
    "https://github.com/acme/do cs",
    "github:acme/docs#--upload-pack=evil",
    "https://github.com/acme/docs/tree/main/../../etc",
  ])("rejects %s", (input) => {
    expect(parseGithubUrl(input)).toBeNull();
  });
});

describe("ingestGithub", () => {
  let work: string;
  let remote: string;

  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
      cwd: remote,
      stdio: "pipe",
    });

  beforeAll(async () => {
    work = await mkdtemp(path.join(tmpdir(), "forma-gh-test-"));
    remote = path.join(work, "remote");
    await mkdir(path.join(remote, "docs"), { recursive: true });
    await writeFile(path.join(remote, "README.md"), "# Readme\n");
    await writeFile(path.join(remote, "docs", "spec.md"), "# Spec\n");
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-q", "-m", "init");
    git("checkout", "-q", "-b", "next");
    await writeFile(path.join(remote, "docs", "next.md"), "# Next\n");
    git("add", ".");
    git("commit", "-q", "-m", "next");
    git("checkout", "-q", "main");
  });

  afterAll(async () => {
    await rm(work, { recursive: true, force: true });
  });

  const remoteUrl = () => `file://${remote}`;

  it("clones the default branch and reports github source info", async () => {
    const result = await ingestGithub("https://github.com/acme/docs", { remoteUrl: remoteUrl() });
    try {
      expect(result.docs.map((d) => d.path)).toEqual(["docs/spec.md", "README.md"]);
      expect(result.source).toMatchObject({
        type: "github",
        url: "https://github.com/acme/docs",
        owner: "acme",
        repo: "docs",
      });
      expect(result.source.type === "github" && result.source.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(existsSync(result.root)).toBe(true);
    } finally {
      await result.dispose();
    }
    expect(existsSync(result.root)).toBe(false);
  });

  it("checks out a ref and a subpath", async () => {
    const result = await ingestGithub("https://github.com/acme/docs/tree/next/docs", {
      remoteUrl: remoteUrl(),
    });
    try {
      expect(result.docs.map((d) => d.path)).toEqual(["next.md", "spec.md"]);
      expect(result.source).toMatchObject({ ref: "next", subpath: "docs" });
    } finally {
      await result.dispose();
    }
  });

  it("reads the repo as it was at a commit a link names", async () => {
    const sha = git("rev-parse", "next").toString().trim();
    for (const ref of [sha, sha.slice(0, 7)]) {
      const result = await ingestGithub(`https://github.com/acme/docs/commit/${ref}`, {
        remoteUrl: remoteUrl(),
      });
      try {
        expect(result.docs.map((d) => d.path)).toEqual([
          "docs/next.md",
          "docs/spec.md",
          "README.md",
        ]);
        expect(result.source).toMatchObject({ commit: sha, pinned: true });
        expect(result.source).not.toHaveProperty("ref");
      } finally {
        await result.dispose();
      }
    }
    await expect(
      ingestGithub("https://github.com/acme/docs/commit/0123456789abcdef", {
        remoteUrl: remoteUrl(),
      }),
    ).rejects.toThrow(/Commit 0123456789ab was not found/);
  });

  it("ends the download when whoever asked stops", async () => {
    // A remote that takes the request and never answers.
    let reached = () => {};
    const asked = new Promise<void>((go) => (reached = go));
    const silent = createServer(() => reached());
    await new Promise<void>((go) => silent.listen(0, "127.0.0.1", go));
    const { port } = silent.address() as AddressInfo;
    const stop = new AbortController();
    try {
      const opening = ingestGithub("https://github.com/acme/docs", {
        remoteUrl: `http://127.0.0.1:${port}/docs.git`,
        signal: stop.signal,
      });
      void asked.then(() => stop.abort());
      await expect(opening).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      silent.closeAllConnections();
      silent.close();
    }
  });

  it("fails cleanly for a missing subpath or ref", async () => {
    await expect(
      ingestGithub("https://github.com/acme/docs/tree/main/nope", { remoteUrl: remoteUrl() }),
    ).rejects.toThrow("Folder not found");
    await expect(
      ingestGithub("github:acme/docs#no-such-branch", { remoteUrl: remoteUrl() }),
    ).rejects.toThrow("no branch or tag called no-such-branch");
  });

  it("ingest() dispatches local paths and github urls", async () => {
    const local = await ingest(remote);
    expect(local.source.type).toBe("local");
    await local.dispose();

    const gh = await ingest("github:acme/docs", { remoteUrl: remoteUrl() });
    expect(gh.source.type).toBe("github");
    await gh.dispose();
  });
});
