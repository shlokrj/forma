import { describe, expect, it } from "vitest";
import { editorUrl, githubUrl, sourceLink } from "./links";

const gh = {
  type: "github" as const,
  url: "https://github.com/acme/app",
  owner: "acme",
  repo: "app",
  commit: "abc1234def",
};

describe("links", () => {
  it("builds vscode links with encoded paths", () => {
    expect(editorUrl("/Users/me/my repo", "docs/spec.md", 12)).toBe(
      "vscode://file/Users/me/my%20repo/docs/spec.md:12",
    );
    expect(editorUrl("/r/", "a.md")).toBe("vscode://file/r/a.md:1");
  });

  it("builds github links pinned to the commit, with subpath and lines", () => {
    expect(githubUrl(gh, "docs/spec.md")).toBe(
      "https://github.com/acme/app/blob/abc1234def/docs/spec.md",
    );
    expect(githubUrl({ ...gh, subpath: "site" }, "a b.md", { start: 3, end: 9 })).toBe(
      "https://github.com/acme/app/blob/abc1234def/site/a%20b.md#L3-L9",
    );
    expect(githubUrl({ ...gh, commit: undefined, ref: "main" }, "x.md", { start: 2 })).toBe(
      "https://github.com/acme/app/blob/main/x.md#L2",
    );
  });

  it("picks the right link for the source", () => {
    expect(sourceLink(gh, "/tmp/x", "a.md").label).toBe("View on GitHub");
    expect(sourceLink({ type: "local", root: "/r" }, "/r", "a.md").label).toBe("Open in VS Code");
  });
});
