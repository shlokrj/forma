import { describe, expect, it } from "vitest";
import { findDoc, normalize, resolveHref } from "./paths";

describe("normalize", () => {
  it.each([
    ["a/./b/../c", "a/c"],
    ["/a//b/", "a/b"],
    ["../x", "../x"],
    ["a/../../x", "../x"],
    [".", ""],
  ])("%s -> %s", (input, out) => {
    expect(normalize(input)).toBe(out);
  });
});

describe("resolveHref", () => {
  it("matches the scanner's link resolution", () => {
    expect(resolveHref("docs/a.md", "b.md#x")).toEqual({
      kind: "internal",
      targetPath: "docs/b.md",
      fragment: "x",
    });
    expect(resolveHref("docs/a.md", "/README.md")).toEqual({
      kind: "internal",
      targetPath: "README.md",
      fragment: null,
    });
    expect(resolveHref("docs/a.md", "my%20file.md")).toMatchObject({
      targetPath: "docs/my file.md",
    });
    expect(resolveHref("a.md", "../../out.md")).toMatchObject({ targetPath: null });
    expect(resolveHref("a.md", "#top")).toEqual({ kind: "anchor", fragment: "top" });
    expect(resolveHref("a.md", "https://x.y/z")).toEqual({
      kind: "external",
      href: "https://x.y/z",
    });
    expect(resolveHref("a.md", "mailto:a@b.c").kind).toBe("external");
  });
});

describe("findDoc", () => {
  const docs = new Set(["README.md", "docs/README.md", "docs/spec.md"]);
  it("finds docs and folder index docs", () => {
    expect(findDoc("docs/spec.md", docs)).toBe("docs/spec.md");
    expect(findDoc("docs", docs)).toBe("docs/README.md");
    expect(findDoc(".", docs)).toBe("README.md");
    expect(findDoc("src", docs)).toBeNull();
  });
});
