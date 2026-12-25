import { describe, expect, it } from "vitest";
import { EMPTY_ROUTE, formatHash, ideaHash, parseHash, placeOf } from "./route";

describe("route", () => {
  it("round-trips every field", () => {
    const r = {
      view: "features" as const,
      doc: "docs/my spec.md",
      line: 14,
      entity: "feature:auth",
      q: null,
      tour: false,
      from: null,
    };
    expect(parseHash(formatHash(r))).toEqual(r);
    expect(formatHash(r)).toBe("#/features?entity=feature%3Aauth&doc=docs%2Fmy+spec.md&line=14");
  });

  it("keeps where the architecture is read from", () => {
    const r = { ...EMPTY_ROUTE, view: "architecture" as const, from: "code" as const };
    expect(formatHash(r)).toBe("#/architecture?from=code");
    expect(parseHash(formatHash(r))).toEqual(r);
    expect(parseHash("#/architecture?from=elsewhere").from).toBeNull();
  });

  it("keeps the question asked", () => {
    const r = { ...EMPTY_ROUTE, view: "ask" as const, q: "What's left in v0.2: beta?" };
    expect(parseHash(formatHash(r))).toEqual(r);
    expect(formatHash(r)).toBe("#/ask?q=What%27s+left+in+v0.2%3A+beta%3F");
  });

  it("reads phase 1 links", () => {
    expect(parseHash("#doc=docs%2Fspec.md")).toEqual({
      ...EMPTY_ROUTE,
      view: "docs",
      doc: "docs/spec.md",
    });
  });

  it("falls back to the overview for anything unknown, and for links from when it was called home", () => {
    expect(parseHash("")).toEqual(EMPTY_ROUTE);
    expect(parseHash("#/nope")).toEqual(EMPTY_ROUTE);
    expect(parseHash("#/home")).toEqual(EMPTY_ROUTE);
    expect(parseHash("#/timeline?line=abc")).toEqual({ ...EMPTY_ROUTE, view: "timeline" });
  });

  it("links to the start of the tour", () => {
    const r = { ...EMPTY_ROUTE, view: "architecture" as const, tour: true };
    expect(formatHash(r)).toBe("#/architecture?tour=1");
    expect(parseHash("#/architecture?tour=1")).toEqual(r);
  });

  it("drops a line without a doc", () => {
    expect(formatHash({ ...EMPTY_ROUTE, line: 3 })).toBe("#/overview");
  });

  it("tells Forma's home, an idea and the open project apart", () => {
    expect(placeOf("")).toBeNull();
    expect(placeOf("#/")).toEqual({ at: "home" });
    expect(placeOf("#/idea")).toEqual({ at: "home" });
    expect(placeOf(ideaHash("a1"))).toEqual({ at: "idea", id: "a1", tab: "overview" });
    expect(placeOf(ideaHash("a1", "files"))).toEqual({ at: "idea", id: "a1", tab: "files" });
    expect(placeOf("#/idea?id=a1&show=nope")).toEqual({ at: "idea", id: "a1", tab: "overview" });
    expect(placeOf("#/idea/shared?d=abc-_1")).toEqual({ at: "shared", code: "abc-_1" });
    for (const h of ["#/overview", "#/home", "#/docs?doc=a.md", "#doc=a.md"])
      expect(placeOf(h)).toEqual({ at: "project" });
  });
});
