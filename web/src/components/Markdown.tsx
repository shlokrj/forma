import type { Root } from "mdast";
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSlug from "rehype-slug";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import { mermaidSource } from "../mermaidSource";
import { resolveHref } from "../paths";
import { MermaidBlock } from "./MermaidBlock";

/** Front matter is shown separately, so drop it from the rendered body. */
function remarkDropFrontmatter() {
  return (tree: Root) => {
    tree.children = tree.children.filter((n) => n.type !== "yaml");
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
      rehypePlugins={[rehypeSlug]}
      components={components}
    >
      {content}
    </ReactMarkdown>
  );
}

export const Markdown = memo(MarkdownImpl);
