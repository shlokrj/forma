import type { Element, ElementContent } from "hast";

const textOf = (nodes: ElementContent[]): string =>
  nodes
    .map((n) => (n.type === "text" ? n.value : n.type === "element" ? textOf(n.children) : ""))
    .join("");

/** The mermaid source of a `<pre><code class="language-mermaid">` block, or null if it isn't one. */
export function mermaidSource(pre: Element | undefined): string | null {
  const code = pre?.children.find(
    (c): c is Element => c.type === "element" && c.tagName === "code",
  );
  const classes = code?.properties.className;
  const isMermaid = Array.isArray(classes) && classes.includes("language-mermaid");
  return code && isMermaid ? textOf(code.children).replace(/\n$/, "") : null;
}

/** First meaningful line of a mermaid error, as a sentence. */
export function mermaidErrorSummary(message: string): string {
  const line =
    message
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? message;
  return line.replace(/:$/, ".");
}
