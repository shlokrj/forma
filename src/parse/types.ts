/**
 * A location in a source file. Lines are 1-based and inclusive.
 * Every extracted element carries one so views can link back and
 * write-back can patch precisely (decision 002).
 */
export interface SourceAnchor {
  path: string;
  startLine: number;
  endLine: number;
}

export interface Section {
  /** GitHub-style slug, unique within the document (`intro`, `intro-1`, …). */
  id: string;
  heading: string;
  /** Heading depth, 1–6. */
  depth: number;
  /** From the heading line to the end of the section's content (nested sections included). */
  anchor: SourceAnchor;
  children: Section[];
}

export type LinkKind = "internal" | "external" | "anchor";

export interface DocLink {
  url: string;
  text: string;
  kind: LinkKind;
  /** For internal links: target path relative to the source root, or null if it points outside it. */
  targetPath: string | null;
  /** Fragment after `#`, if any. */
  fragment: string | null;
  sectionId: string | null;
  anchor: SourceAnchor;
}

export interface DocTask {
  text: string;
  checked: boolean;
  sectionId: string | null;
  anchor: SourceAnchor;
}

export interface DocCodeBlock {
  lang: string | null;
  meta: string | null;
  value: string;
  sectionId: string | null;
  anchor: SourceAnchor;
}

export interface DocTable {
  header: string[];
  rows: string[][];
  sectionId: string | null;
  anchor: SourceAnchor;
}

export interface ParsedDoc {
  path: string;
  /** Front matter `title`, else the first h1, else the first heading, else the file name. */
  title: string;
  frontmatter: Record<string, unknown> | null;
  frontmatterError: string | null;
  lineCount: number;
  wordCount: number;
  /** Top-level sections. Nested headings appear under their parents. */
  sections: Section[];
  links: DocLink[];
  tasks: DocTask[];
  codeBlocks: DocCodeBlock[];
  tables: DocTable[];
}
