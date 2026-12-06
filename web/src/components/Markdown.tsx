import type { Element, Root as HastRoot } from "hast";
import type { Root } from "mdast";
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSlug from "rehype-slug";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import { mermaidSource } from "../mermaidSource";
import { resolveHref } from "../paths";
import { MermaidBlock } from "./MermaidBlock";

/** Front matter is shown separately, so drop it from the rendered body. */
function remarkDropFrontmatter() {
  return (tree: Root) => {
    tree.children = tree.children.filter((n) => n.type !== "yaml");
  };
}

const BLOCKS = new Set([
  "p",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "pre",
  "blockquote",
  "table",
  "tr",
  "hr",
]);

/** Tag block elements with their source line, so the panel can scroll to "spec.md:14". */
function rehypeSourceLines() {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: Element) => {
      if (node.position && BLOCKS.has(node.tagName))
        node.properties.dataLine = node.position.start.line;
    });
  };
}

interface Props {
  path: string;
  content: string;
  /** Called for links to other files in the repo. */
  onInternalLink: (targetPath: string | null, fragment: string | null) => void;
  onAnchor: (fragment: string) => void;
}

function MarkdownImpl({ path, content, onInternalLink, onAnchor }: Props) {
  const components: Components = {
    a({ href = "", children, node: _node, ...rest }) {
      const resolved = resolveHref(path, href);
      if (resolved.kind === "external") {
        return (
          <a {...rest} href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        );
      }
      return (
        <a
          {...rest}
          href={href}
          onClick={(e) => {
            e.preventDefault();
            if (resolved.kind === "anchor") onAnchor(resolved.fragment);
            else onInternalLink(resolved.targetPath, resolved.fragment);
          }}
        >
          {children}
        </a>
      );
    },
    pre({ node, children, ...rest }) {
      const diagram = mermaidSource(node);
      if (diagram !== null) return <MermaidBlock code={diagram} />;
      return <pre {...rest}>{children}</pre>;
    },
    img({ alt }) {
      return <span className="md-image">{alt ? `Image: ${alt}` : "Image"}</span>;
    },
  };

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkFrontmatter, remarkDropFrontmatter]}
      rehypePlugins={[rehypeSlug, rehypeSourceLines]}
      components={components}
    >
      {content}
    </ReactMarkdown>
  );
}

export const Markdown = memo(MarkdownImpl);
