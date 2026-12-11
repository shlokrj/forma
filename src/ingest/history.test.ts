import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestGithub } from "./github.js";
import { earlierDocs } from "./history.js";

describe("docs a repo used to have", () => {
  let work: string;
  let remote: string;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
      cwd: remote,
      stdio: "pipe",
    })
      .toString()
      .trim();
  const remoteUrl = () => `file://${remote}`;
  let withDocs: string;
  let removedIn: string;

  beforeAll(async () => {
    work = await mkdtemp(path.join(tmpdir(), "forma-history-test-"));
    remote = path.join(work, "remote");
    await mkdir(path.join(remote, "agents-kit"), { recursive: true });
    await mkdir(path.join(remote, "src"), { recursive: true });
    await writeFile(path.join(remote, "src", "app.ts"), "export const x = 1;\n");
    await writeFile(path.join(remote, "agents-kit", "spec.md"), "# Spec\n");
    await writeFile(path.join(remote, "agents-kit", "roadmap.md"), "# Roadmap\n");
    await writeFile(path.join(remote, "agents-kit", "decisions.md"), "# Decisions\n");
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-q", "-m", "build it from the spec");
    withDocs = git("rev-parse", "HEAD");
    git("rm", "-q", "-r", "agents-kit");
    git("commit", "-q", "-m", "remove the agent kit");
    removedIn = git("rev-parse", "HEAD");
    await writeFile(path.join(remote, "src", "app.ts"), "export const x = 2;\n");
    await writeFile(path.join(remote, "NOTES.md"), "# Notes\n");
    git("add", ".");
    git("commit", "-q", "-m", "keep going");
    // A stray file removed later is not the docs being removed.
    git("rm", "-q", "NOTES.md");
    git("commit", "-q", "-m", "drop notes");
  });

  afterAll(async () => {
    await rm(work, { recursive: true, force: true });
  });

  it("finds the commit before the docs were removed, and a link that opens it", async () => {
    const now = await ingestGithub("https://github.com/acme/app", { remoteUrl: remoteUrl() });
    try {
      expect(now.docs).toEqual([]);

      const found = await earlierDocs(now.source, { remoteUrl: remoteUrl() });
      expect(found).toMatchObject({
        commit: withDocs,
        docs: 3,
        removedIn,
        removedMessage: "remove the agent kit",
        link: `https://github.com/acme/app/commit/${withDocs}`,
      });
      const then = await ingestGithub(found!.link, { remoteUrl: remoteUrl() });
      try {
        expect(then.docs.map((d) => d.path)).toEqual([
          "agents-kit/decisions.md",
          "agents-kit/roadmap.md",
          "agents-kit/spec.md",
        ]);
      } finally {
        await then.dispose();
      }
    } finally {
      await now.dispose();
    }
  });

  it("finds nothing for a commit a link names, or a repo that never removed docs", async () => {
    const pinned = await ingestGithub(`https://github.com/acme/app/commit/${removedIn}`, {
      remoteUrl: remoteUrl(),
    });
    try {
      expect(await earlierDocs(pinned.source, { remoteUrl: remoteUrl() })).toBeNull();
    } finally {
      await pinned.dispose();
    }
    expect(await earlierDocs({ type: "local", root: remote })).toBeNull();
  });
});
