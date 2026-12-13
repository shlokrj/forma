import path from "node:path";
import GithubSlugger from "github-slugger";
import type { Definition, Heading, Nodes, Root } from "mdast";
import { toString } from "mdast-util-to-string";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { visitParents } from "unist-util-visit-parents";
import { parse as parseYaml } from "yaml";
import type {
  DocCodeBlock,
  DocLink,
  DocListItem,
  DocParagraph,
  DocTable,
  DocTask,
  LinkKind,
  ParsedDoc,
  Section,
  SourceAnchor,
} from "./types.js";

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ["yaml"]);

export function parseMarkdownAst(content: string): Root {
  return processor.parse(content);
}

function countLines(content: string): number {
  if (content === "") return 0;
  const lines = content.split(/\r?\n/);
  return content.endsWith("\n") ? lines.length - 1 : lines.length;
}

function countWords(text: string): number {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

/** Classify a link URL and resolve internal ones against the doc's folder. */
export function resolveLink(
  docPath: string,
  url: string,
): { kind: LinkKind; targetPath: string | null; fragment: string | null } {
  const hashAt = url.indexOf("#");
  const fragment = hashAt >= 0 ? url.slice(hashAt + 1) || null : null;
  const target = hashAt >= 0 ? url.slice(0, hashAt) : url;

  if (target === "") return { kind: "anchor", targetPath: null, fragment };
  // Any scheme (http:, mailto:, vscode:, …) or protocol-relative URL is external.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
    return { kind: "external", targetPath: null, fragment };
  }

  let decoded = target.split("?")[0] ?? "";
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep the raw path when it is not valid URI encoding
  }
  const joined = decoded.startsWith("/")
    ? path.posix.normalize(decoded.slice(1))
    : path.posix.join(path.posix.dirname(docPath), decoded);
  const normalized = joined.replace(/\/$/, "");
  const outside = normalized === ".." || normalized.startsWith("../");
  return { kind: "internal", targetPath: outside ? null : normalized || ".", fragment };
}

interface HeadingInfo {
  node: Heading;
  section: Section;
}

/** Parse one Markdown document into sections, links, tasks, code blocks and tables. */
export function parseMarkdown(docPath: string, content: string): ParsedDoc {
  const tree = parseMarkdownAst(content);
  const lineCount = countLines(content);

  const anchorOf = (node: Nodes): SourceAnchor => ({
    path: docPath,
    startLine: node.position?.start.line ?? 1,
    endLine: node.position?.end.line ?? node.position?.start.line ?? 1,
  });

  // Front matter
  let frontmatter: Record<string, unknown> | null = null;
  let frontmatterError: string | null = null;
  const yamlNode = tree.children.find((n) => n.type === "yaml");
  if (yamlNode && yamlNode.type === "yaml") {
    try {
      const data: unknown = parseYaml(yamlNode.value);
      if (data && typeof data === "object" && !Array.isArray(data)) {
        frontmatter = data as Record<string, unknown>;
      } else if (data != null) {
        frontmatterError = "front matter is not a key/value mapping";
      }
    } catch (err) {
      frontmatterError = err instanceof Error ? err.message : String(err);
    }
  }

  // Sections: build a tree from the (flat) heading list.
  const slugger = new GithubSlugger();
  const headings: HeadingInfo[] = [];
  visit(tree, "heading", (node) => {
    const heading = toString(node).trim();
    headings.push({
      node,
      section: {
        id: slugger.slug(heading),
        heading,
        depth: node.depth,
        anchor: anchorOf(node),
        children: [],
      },
    });
  });

  // Last non-blank line, so sections don't end on trailing blank lines.
  const lines = content.split(/\r?\n/);
  const lastContentLineBefore = (line: number): number => {
    let l = Math.min(line, lines.length);
    while (l > 1 && (lines[l - 1] ?? "").trim() === "") l--;
    return l;
  };

  const roots: Section[] = [];
  const stack: Section[] = [];
  headings.forEach(({ section }, i) => {
    const next = headings.slice(i + 1).find((h) => h.section.depth <= section.depth);
    const end = next ? next.section.anchor.startLine - 1 : lineCount;
    section.anchor.endLine = Math.max(section.anchor.startLine, lastContentLineBefore(end));

    while (stack.length && (stack[stack.length - 1]?.depth ?? 0) >= section.depth) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(section);
    else roots.push(section);
    stack.push(section);
  });

  /** Id of the innermost section containing a line, or null before the first heading. */
  const sectionAt = (line: number): string | null => {
    let id: string | null = null;
    for (const { section } of headings) {
      if (section.anchor.startLine > line) break;
      id = section.id;
    }
    return id;
  };

  // Reference-style link definitions.
  const definitions = new Map<string, Definition>();
  visit(tree, "definition", (node) => {
    definitions.set(node.identifier.toLowerCase(), node);
  });

  const listItems: DocListItem[] = [];
  const paragraphs: DocParagraph[] = [];
  visitParents(tree, (node, ancestors) => {
    if (node.type === "listItem") {
      const parentList = ancestors[ancestors.length - 1];
      const first = node.children[0];
      const anchor = anchorOf(node);
      listItems.push({
        text: first && first.type !== "list" ? toString(first).trim() : "",
        checked: typeof node.checked === "boolean" ? node.checked : null,
        depth: ancestors.filter((a) => a.type === "list").length,
        ordered: parentList?.type === "list" ? Boolean(parentList.ordered) : false,
        sectionId: sectionAt(anchor.startLine),
        anchor,
      });
    } else if (node.type === "paragraph" && !ancestors.some((a) => a.type === "listItem")) {
      const anchor = anchorOf(node);
      paragraphs.push({
        text: toString(node).trim(),
        sectionId: sectionAt(anchor.startLine),
        anchor,
      });
    }
  });

  const links: DocLink[] = [];
  const tasks: DocTask[] = [];
  const codeBlocks: DocCodeBlock[] = [];
  const tables: DocTable[] = [];

  const pushLink = (url: string, node: Nodes) => {
    const anchor = anchorOf(node);
    links.push({
      url,
      text: toString(node).trim(),
      ...resolveLink(docPath, url),
      sectionId: sectionAt(anchor.startLine),
      anchor,
    });
  };

  visit(tree, (node) => {
    switch (node.type) {
      case "link":
        pushLink(node.url, node);
        break;
      case "linkReference": {
        const def = definitions.get(node.identifier.toLowerCase());
        if (def) pushLink(def.url, node);
        break;
      }
      case "listItem":
        if (typeof node.checked === "boolean") {
          const first = node.children[0];
          const anchor = anchorOf(node);
          tasks.push({
            text: first ? toString(first).trim() : "",
            checked: node.checked,
            sectionId: sectionAt(anchor.startLine),
            anchor,
          });
        }
        break;
      case "code": {
        const anchor = anchorOf(node);
        codeBlocks.push({
          lang: node.lang ?? null,
          meta: node.meta ?? null,
          value: node.value,
          sectionId: sectionAt(anchor.startLine),
          anchor,
        });
        break;
      }
      case "table": {
        const [head, ...body] = node.children.map((row) =>
          row.children.map((cell) => toString(cell).trim()),
        );
        const anchor = anchorOf(node);
        tables.push({
          header: head ?? [],
          rows: body,
          sectionId: sectionAt(anchor.startLine),
          anchor,
        });
        break;
      }
    }
  });

  const fmTitle = typeof frontmatter?.title === "string" ? frontmatter.title.trim() : "";
  const h1 = headings.find((h) => h.section.depth === 1)?.section.heading;
  // A README often centres its title in HTML: <h1 align="center">forma</h1>.
  const htmlH1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i
    .exec(content)?.[1]
    ?.replace(/<[^>]+>/g, "")
    .trim();
  const title =
    fmTitle || h1 || htmlH1 || headings[0]?.section.heading || path.posix.basename(docPath);

  const bodyText = tree.children
    .filter((n) => n.type !== "yaml" && n.type !== "code")
    .map((n) => toString(n))
    .join(" ");

  return {
    path: docPath,
    title,
    frontmatter,
    frontmatterError,
    lineCount,
    wordCount: countWords(bodyText),
    sections: roots,
    links,
    tasks,
    listItems,
    paragraphs,
    codeBlocks,
    tables,
  };
}
