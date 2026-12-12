import { describe, expect, it } from "vitest";
import { linkCitations } from "./AgentAnswer";

describe("linkCitations", () => {
  it("links bracketed citations, one or several", () => {
    expect(linkCitations("Seven days [docs/arch.md:21].")).toBe(
      "Seven days. [arch.md:21](cite:docs%2Farch.md:21)",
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

  it("reads the forms models drift to", () => {
    const at = (line: number) => `[README.md:${line}](cite:README.md:${line})`;
    expect(linkCitations("bot play【README.md:3-L5】【README.md:53-L60】.")).toBe(
      `bot play. ${at(3)} ${at(53)}`,
    );
    expect(linkCitations("play 【README.md:3\u2011L5】.")).toBe(`play. ${at(3)}`);
    expect(linkCitations("x 【README.md†L3-L5】")).toBe(`x ${at(3)}`);
    expect(linkCitations("x 【4†README.md:3】")).toBe(`x ${at(3)}`);
    expect(linkCitations("x [README.md#L3]")).toBe(`x ${at(3)}`);
    expect(linkCitations("x [README.md lines 3-5]")).toBe(`x ${at(3)}`);
    expect(linkCitations("x [README.md:3-5, 12]")).toBe(`x ${at(3)} ${at(12)}`);
    expect(linkCitations("README.md:3-L5 says so")).toBe(`${at(3)} says so`);
  });

  it("keeps the stop where it is when the reference is part of the sentence", () => {
    expect(linkCitations("See docs/a.md:3.")).toBe("See [docs/a.md:3](cite:docs%2Fa.md:3).");
    expect(linkCitations("- [a.md:3], then")).toBe("- [a.md:3](cite:a.md:3), then");
  });

  it("links a path with a space whole, and leaves Markdown links alone", () => {
    expect(linkCitations("x 【docs/My plan.md:4】")).toBe(
      "x [My plan.md:4](cite:docs%2FMy%20plan.md:4)",
    );
    expect(linkCitations("[site](https://a.dev) and 【a note】")).toBe(
      "[site](https://a.dev) and 【a note】",
    );
  });
});
