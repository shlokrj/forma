import { describe, expect, it } from "vitest";
import { pageOf, placeOf, problemsOf, statusOf, type Brief, type DocsCheck } from "./view";

const check: DocsCheck = {
  files: [
    { path: "docs/spec.md", state: "written", note: "Forma read 3 requirements in it." },
    { path: "docs/roadmap.md", state: "off", note: "Forma finds no milestones in it to draw." },
    { path: "AGENTS.md", state: "missing", note: "Not written yet." },
  ],
  more: [],
  done: 1,
  total: 3,
};

describe("what the extension shows", () => {
  it("reads Forma's places, lines counted from 1", () => {
    expect(placeOf("docs/a b.md:12")).toEqual({ path: "docs/a b.md", line: 12 });
    expect(placeOf("nowhere")).toBeNull();
  });

  it("puts each disagreement at its doc's line, with what the code says beside it", () => {
    const byFile = problemsOf([
      {
        status: "contradicted",
        message: "The doc says 24 hours; the code says 7 days.",
        doc: { text: "Sessions expire after 24 hours.", at: "README.md:3" },
        found: [{ label: "SESSION_TTL_SECONDS = 7 days", at: "src/session.ts:1" }],
      },
    ]);
    expect(byFile.get("README.md")).toEqual([
      {
        line: 2,
        message: "The doc says 24 hours; the code says 7 days.",
        related: [{ path: "src/session.ts", line: 0, message: "SESSION_TTL_SECONDS = 7 days" }],
      },
    ]);
  });

  it("counts the docs written as asked, and names those that aren't", () => {
    expect(statusOf(check)).toEqual({
      text: "$(file-text) 1 of 3 docs",
      tooltip: "Forma: docs/roadmap.md (not as asked), AGENTS.md (not yet)",
    });
    expect(statusOf({ ...check, total: 0, files: [] })).toBeNull();
  });

  it("draws the idea's page with no scripts, and escapes what the idea says", () => {
    const brief: Brief = {
      name: "Fair<share>",
      idea: "",
      summary: "Chores & turns",
      features: [{ name: "Swap turns", what: "" }],
      parts: [
        { name: "App", what: "", uses: ["Server"] },
        { name: "Server", what: "", uses: [] },
      ],
      settled: [],
      open: [{ ask: "Who?", why: "It decides sign-in.", options: [] }],
      files: check.files.map((f) => ({ path: f.path, why: "" })),
    };
    const html = pageOf(brief, check, "vscode-resource:");
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("Fair&lt;share&gt;");
    expect(html).toContain("Chores &amp; turns");
    expect(html).toContain("Used by App");
    expect(html).toContain("Not as asked");
    expect(html).toContain("command:forma.openDoc?");
  });
});
