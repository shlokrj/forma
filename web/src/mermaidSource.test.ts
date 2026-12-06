import type { Element } from "hast";
import { describe, expect, it } from "vitest";
import { mermaidErrorSummary, mermaidSource } from "./mermaidSource";

const pre = (lang: string | null, text: string): Element => ({
  type: "element",
  tagName: "pre",
  properties: {},
  children: [
    {
      type: "element",
      tagName: "code",
      properties: lang ? { className: [`language-${lang}`] } : {},
      children: [{ type: "text", value: text }],
    },
  ],
});

describe("mermaidSource", () => {
  it("extracts mermaid code without the trailing newline", () => {
    expect(mermaidSource(pre("mermaid", "flowchart LR\n  A --> B\n"))).toBe(
      "flowchart LR\n  A --> B",
    );
  });

  it("ignores other languages and unlabeled blocks", () => {
    expect(mermaidSource(pre("ts", "const x = 1"))).toBeNull();
    expect(mermaidSource(pre(null, "flowchart LR"))).toBeNull();
    expect(mermaidSource(undefined)).toBeNull();
  });
});

describe("mermaidErrorSummary", () => {
  it("keeps the first line and ends it as a sentence", () => {
    expect(mermaidErrorSummary("Parse error on line 3:\n...A -->\n---^")).toBe(
      "Parse error on line 3.",
    );
    expect(mermaidErrorSummary("\n  No diagram type detected")).toBe("No diagram type detected");
  });
});
