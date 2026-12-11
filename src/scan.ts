import { readFile, stat } from "node:fs/promises";
import ignore from "ignore";
import path from "node:path";
import { ingest, type SourceInfo } from "./ingest/index.js";
import type { GithubIngestOptions } from "./ingest/github.js";
import { indexCode, type CodeIndex } from "./code/index.js";
import { classifyDoc, type Classification } from "./classify/classify.js";
import { buildDocGraph, type DocGraph, type PathStatus } from "./graph/docgraph.js";
import { buildProjectModel } from "./model/resolve.js";
import type { ProjectModel } from "./model/types.js";
import { verify, type Verification } from "./verify/index.js";
import { parseMarkdown } from "./parse/markdown.js";
import type { DocLink, ParsedDoc } from "./parse/types.js";

export interface BrokenLink {
  from: string;
  link: DocLink;
}

export interface ScannedDoc extends ParsedDoc {
  classification: Classification;
  /** Raw file text. Only present when scanning with `includeContent`. */
  content?: string;
}

export interface ScanResult {
  source: SourceInfo;
  root: string;
  docs: ScannedDoc[];
  /** Docs and the explicit links between them. */
  graph: DocGraph;
  /** Features, components, requirements, … extracted from the docs and merged across them. */
  model: ProjectModel;
  /** Files, symbols, routes and config values read from the source code. */
  code: CodeIndex;
  /** What the docs say, checked against each other and against the code. */
  verification: Verification;
  /** Internal links whose target does not exist under the root. */
  brokenLinks: BrokenLink[];
  skipped: { path: string; reason: string }[];
}

export type ScanOptions = GithubIngestOptions & {
  /** Keep a cloned GitHub checkout instead of deleting it after the scan. */
  keepClone?: boolean;
  /** Keep each doc's raw text on `ScannedDoc.content`. */
  includeContent?: boolean;
};

/** Ingest a local folder or GitHub repo, parse every doc and check internal links. */
export async function scan(input: string, options: ScanOptions = {}): Promise<ScanResult> {
  const ingested = await ingest(input, options);
  try {
    const docs: ScannedDoc[] = ingested.docs.map((d) => {
      const parsed = parseMarkdown(d.path, d.content);
      const classification = classifyDoc(parsed, d.content);
      return options.includeContent
        ? { ...parsed, classification, content: d.content }
        : { ...parsed, classification };
    });

    // Resolve every internal link target on disk once.
    const status = new Map<string, PathStatus>();
    const docPaths = new Set(docs.map((d) => d.path));
    for (const doc of docs) {
      for (const link of doc.links) {
        const target = link.targetPath;
        if (link.kind !== "internal" || target === null || status.has(target)) continue;
        if (docPaths.has(target)) {
          status.set(target, "file");
          continue;
        }
        const st = await stat(path.join(ingested.root, target)).catch(() => null);
        status.set(target, st ? (st.isDirectory() ? "dir" : "file") : "missing");
      }
    }

    const brokenLinks: BrokenLink[] = [];
    for (const doc of docs) {
      for (const link of doc.links) {
        if (link.kind !== "internal") continue;
        if (link.targetPath === null || status.get(link.targetPath) === "missing") {
          brokenLinks.push({ from: doc.path, link });
        }
      }
    }

    const graph = buildDocGraph(docs, (p) => status.get(p) ?? "missing");
    const model = buildProjectModel(docs);
    const code = await indexCode(ingested.root, ingested.files);
    const gitignored = await gitignoreMatcher(ingested.root, ingested.files);
    const verification = verify(docs, model, code, { present: ingested.present, gitignored });

    return {
      source: ingested.source,
      root: ingested.root,
      docs,
      graph,
      model,
      code,
      verification,
      brokenLinks,
      skipped: ingested.skipped,
    };
  } finally {
    if (!options.keepClone) await ingested.dispose();
  }
}

/**
 * Whether the repo's .gitignore files keep a path out of git: such a file (a downloaded video,
 * a local config) is left out on purpose, so a doc that names it is not describing a lost file.
 */
async function gitignoreMatcher(root: string, files: string[]): Promise<(p: string) => boolean> {
  const scopes: { base: string; ig: ReturnType<typeof ignore> }[] = [];
  for (const f of files) {
    if (f !== ".gitignore" && !f.endsWith("/.gitignore")) continue;
    const text = await readFile(path.join(root, f), "utf8").catch(() => "");
    if (text) scopes.push({ base: f.slice(0, -".gitignore".length), ig: ignore().add(text) });
  }
  return (p) =>
    scopes.some(
      ({ base, ig }) =>
        p.startsWith(base) && p.length > base.length && ig.ignores(p.slice(base.length)),
    );
}
