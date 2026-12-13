import { describe, expect, it } from "vitest";
import {
  ago,
  projectKey,
  repoOf,
  reposToOffer,
  sameProject,
  shortName,
  versionOf,
} from "./OpenProject";

describe("naming a project to open", () => {
  it("names a repo, and the commit or branch a link points at", () => {
    expect(shortName("https://github.com/shlokrj/surg-f")).toBe("shlokrj/surg-f");
    expect(
      shortName(
        "https://github.com/shlokrj/surg-f/commit/9da2d20f260b2d539cc5f7aa774694256399106e",
      ),
    ).toBe("shlokrj/surg-f at commit 9da2d20");
    expect(shortName("https://github.com/acme/app/tree/develop/docs")).toBe("acme/app at develop");
    expect(shortName("github.com/acme/app.git")).toBe("acme/app");
  });

  it("names a folder by its last part", () => {
    expect(shortName("/Users/me/code/forma/")).toBe("forma");
  });
});

describe("the repos a signed-in visitor is offered", () => {
  const repo = (name: string, priv = false) => ({
    name,
    private: priv,
    description: null,
    pushedAt: "2026-12-01T00:00:00Z",
    url: `https://github.com/${name}`,
  });
  const mine = [repo("acme/api", true), repo("acme/site"), repo("me/notes", true)];

  it("puts what was opened lately first, then the rest, without listing one twice", () => {
    const offered = reposToOffer(
      ["github.com/me/notes", "github.com/facebook/react", "/some/folder"],
      mine,
      "",
    );
    expect(offered.map((x) => x.name)).toEqual([
      "me/notes",
      "facebook/react",
      "acme/api",
      "acme/site",
    ]);
    expect(offered[0]!.repo?.private).toBe(true);
    expect(offered[1]!.repo).toBeUndefined();
  });

  it("narrows to what is typed, a link or a part of a name", () => {
    expect(reposToOffer([], mine, "acme").map((x) => x.name)).toEqual(["acme/api", "acme/site"]);
    expect(reposToOffer([], mine, "https://github.com/acme/api/").map((x) => x.name)).toEqual([
      "acme/api",
    ]);
    expect(reposToOffer([], mine, "nothing")).toEqual([]);
  });

  it("says how long ago a repo changed", () => {
    const now = Date.parse("2026-12-13T00:00:00Z");
    expect(ago("2026-12-12T23:59:30Z", now)).toBe("just now");
    expect(ago("2026-12-12T23:00:00Z", now)).toBe("1 hour ago");
    expect(ago("2026-12-10T00:00:00Z", now)).toBe("3 days ago");
    expect(ago("2025-11-01T00:00:00Z", now)).toBe("1 year ago");
  });
});

describe("the same project, however it was written", () => {
  it("is one repo whether written with https or not, and one line for its last commit", () => {
    expect(sameProject("github.com/shlokrj/forma", "https://github.com/shlokrj/forma")).toBe(true);
    expect(sameProject("github.com/shlokrj/Forma/", "github.com/shlokrj/forma")).toBe(true);
    const a = "https://github.com/shlokrj/surg-f/commit/9da2d20aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const b = "https://github.com/shlokrj/surg-f/commit/1234567aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(sameProject(a, b)).toBe(true);
    // At a commit and as itself are two lines.
    expect(sameProject(a, "github.com/shlokrj/surg-f")).toBe(false);
    expect(sameProject("github.com/a/b/tree/dev", "github.com/a/b")).toBe(false);
  });

  it("says which version a link is, and names the open project the way a link is named", () => {
    expect(versionOf("https://github.com/a/b/commit/9da2d20")).toBe("commit 9da2d20");
    expect(versionOf("https://github.com/a/b/tree/dev")).toBe("dev");
    expect(versionOf("github.com/a/b")).toBeNull();
    expect(repoOf("https://github.com/a/b.git")).toBe("a/b");
    const at = {
      type: "github" as const,
      url: "",
      owner: "a",
      repo: "b",
      commit: "9da2d20ffff",
      pinned: true,
    };
    expect(projectKey(at)).toBe(shortName("https://github.com/a/b/commit/9da2d20ffff"));
    expect(projectKey({ ...at, pinned: false })).toBe("a/b");
  });

  it("lists a repo opened at a commit at that commit and again as itself", () => {
    const repo = {
      name: "a/b",
      private: true,
      description: null,
      pushedAt: null,
      url: "https://github.com/a/b",
    };
    const offered = reposToOffer(["https://github.com/a/b/commit/9da2d20"], [repo], "");
    expect(offered.map((o) => [o.name, o.input])).toEqual([
      ["a/b", "https://github.com/a/b/commit/9da2d20"],
      ["a/b", "https://github.com/a/b"],
    ]);
  });
});
