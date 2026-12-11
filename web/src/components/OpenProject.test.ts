import { describe, expect, it } from "vitest";
import { shortName } from "./OpenProject";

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
