import { describe, expect, it } from "vitest";
import { linkCitations } from "./AgentAnswer";

describe("linkCitations", () => {
  it("links bracketed citations, one or several", () => {
    expect(linkCitations("Seven days [docs/arch.md:21].")).toBe(
      "Seven days [arch.md:21](cite:docs%2Farch.md:21).",
    );
    expect(linkCitations("[a.md:3, src/b.ts:9]")).toBe(
      "[a.md:3](cite:a.md:3) [b.ts:9](cite:src%2Fb.ts:9)",
    );
  });

  it("links file:line written into a sentence, once", () => {
    expect(linkCitations("docs/spec.md:23 says 24 hours")).toBe(
      "[docs/spec.md:23](cite:docs%2Fspec.md:23) says 24 hours",
    );
    expect(linkCitations("x [docs/spec.md:23]")).toBe("x [spec.md:23](cite:docs%2Fspec.md:23)");
  });

  it("leaves other brackets and times alone", () => {
    expect(linkCitations("[not a cite] at 10:30")).toBe("[not a cite] at 10:30");
  });
});
