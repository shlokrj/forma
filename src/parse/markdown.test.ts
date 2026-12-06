import { describe, expect, it } from "vitest";
import { parseMarkdown, resolveLink } from "./markdown.js";
import type { Section } from "./types.js";

const doc = `---
title: Auth spec
status: draft
---

Intro before any heading.

# Authentication

Users sign in with [email](#email-login) and see [the design](../design/login.md#form).

## Requirements

- [x] Login endpoint
- [ ] Password reset
- plain item

| Rule | Value |
| ---- | ----- |
| Session expiry | 24h |

## Flow

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

See [external docs][ext] and <https://example.com>.

[ext]: https://auth.example.com/docs

# Requirements

Duplicate heading text.


`;

function outline(sections: Section[]): unknown[] {
  return sections.map((s) => [
    s.id,
    s.depth,
    s.anchor.startLine,
    s.anchor.endLine,
    outline(s.children),
  ]);
}

describe("parseMarkdown", () => {
  const parsed = parseMarkdown("docs/auth/spec.md", doc);

  it("reads front matter and prefers its title", () => {
    expect(parsed.frontmatter).toEqual({ title: "Auth spec", status: "draft" });
    expect(parsed.frontmatterError).toBeNull();
    expect(parsed.title).toBe("Auth spec");
  });

  it("builds a section tree with unique ids and line ranges", () => {
    expect(outline(parsed.sections)).toEqual([
      [
        "authentication",
        1,
        8,
        31,
        [
          ["requirements", 2, 12, 20, []],
          ["flow", 2, 22, 31, []],
        ],
      ],
      ["requirements-1", 1, 33, 35, []],
    ]);
  });

  it("extracts tasks with checked state and section", () => {
    expect(parsed.tasks).toEqual([
      {
        text: "Login endpoint",
        checked: true,
        sectionId: "requirements",
        anchor: { path: "docs/auth/spec.md", startLine: 14, endLine: 14 },
      },
      {
        text: "Password reset",
        checked: false,
        sectionId: "requirements",
        anchor: { path: "docs/auth/spec.md", startLine: 15, endLine: 15 },
      },
    ]);
  });

  it("extracts and classifies links, including reference and autolinks", () => {
    expect(
      parsed.links.map((l) => [l.text, l.kind, l.targetPath, l.fragment, l.sectionId]),
    ).toEqual([
      ["email", "anchor", null, "email-login", "authentication"],
      ["the design", "internal", "docs/design/login.md", "form", "authentication"],
      ["external docs", "external", null, null, "flow"],
      ["https://example.com", "external", null, null, "flow"],
    ]);
  });

  it("extracts every list item with depth and checked state", () => {
    expect(
      parsed.listItems.map((i) => [i.text, i.checked, i.depth, i.sectionId, i.anchor.startLine]),
    ).toEqual([
      ["Login endpoint", true, 1, "requirements", 14],
      ["Password reset", false, 1, "requirements", 15],
      ["plain item", null, 1, "requirements", 16],
    ]);
  });

  it("extracts paragraphs outside lists", () => {
    expect(parsed.paragraphs.map((p) => [p.text.slice(0, 20), p.sectionId])).toEqual([
      ["Intro before any hea", null],
      ["Users sign in with e", "authentication"],
      ["See external docs an", "flow"],
      ["Duplicate heading te", "requirements-1"],
    ]);
  });

  it("extracts code blocks with language", () => {
    expect(parsed.codeBlocks).toHaveLength(1);
    expect(parsed.codeBlocks[0]).toMatchObject({
      lang: "mermaid",
      value: "flowchart LR\n  A --> B",
      sectionId: "flow",
      anchor: { startLine: 24, endLine: 27 },
    });
  });

  it("extracts tables", () => {
    expect(parsed.tables).toEqual([
      {
        header: ["Rule", "Value"],
        rows: [["Session expiry", "24h"]],
        sectionId: "requirements",
        anchor: { path: "docs/auth/spec.md", startLine: 18, endLine: 20 },
      },
    ]);
  });

  it("counts lines and words", () => {
    expect(parsed.lineCount).toBe(37);
    expect(parsed.wordCount).toBeGreaterThan(20);
  });
});

describe("titles", () => {
  it("falls back to first h1, then first heading, then file name", () => {
    expect(parseMarkdown("a.md", "## Sub\n\n# Main\n").title).toBe("Main");
    expect(parseMarkdown("a.md", "### Only\n").title).toBe("Only");
    expect(parseMarkdown("notes/a.md", "no headings").title).toBe("a.md");
  });
});

describe("front matter errors", () => {
  it("reports invalid yaml without throwing", () => {
    const parsed = parseMarkdown("a.md", "---\ntitle: [unclosed\n---\n# Hi\n");
    expect(parsed.frontmatter).toBeNull();
    expect(parsed.frontmatterError).toBeTruthy();
    expect(parsed.title).toBe("Hi");
  });

  it("rejects non-mapping front matter", () => {
    const parsed = parseMarkdown("a.md", "---\n- a\n- b\n---\n");
    expect(parsed.frontmatterError).toMatch(/mapping/);
  });
});

describe("nested lists", () => {
  it("records depth and order, and keeps nested items out of the parent's text", () => {
    const parsed = parseMarkdown("a.md", "1. one\n   - inner [x]\n   - [ ] sub task\n2. two\n");
    expect(parsed.listItems.map((i) => [i.text, i.depth, i.ordered, i.checked])).toEqual([
      ["one", 1, true, null],
      ["inner [x]", 2, false, null],
      ["sub task", 2, false, false],
      ["two", 1, true, null],
    ]);
  });
});

describe("empty documents", () => {
  it("parses an empty file", () => {
    const parsed = parseMarkdown("empty.md", "");
    expect(parsed).toMatchObject({ lineCount: 0, wordCount: 0, sections: [], links: [] });
  });
});

describe("resolveLink", () => {
  it.each([
    ["docs/a.md", "b.md", "internal", "docs/b.md", null],
    ["docs/a.md", "./sub/c.md#x", "internal", "docs/sub/c.md", "x"],
    ["docs/a.md", "/README.md", "internal", "README.md", null],
    ["docs/a.md", "../src/", "internal", "src", null],
    ["docs/a.md", "my%20file.md", "internal", "docs/my file.md", null],
    ["a.md", "../outside.md", "internal", null, null],
    ["a.md", "#top", "anchor", null, "top"],
    ["a.md", "mailto:x@y.z", "external", null, null],
    ["a.md", "//cdn.example.com/x", "external", null, null],
  ])("%s + %s", (from, url, kind, targetPath, fragment) => {
    expect(resolveLink(from, url)).toEqual({ kind, targetPath, fragment });
  });
});
