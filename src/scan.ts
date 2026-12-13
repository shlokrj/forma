import { readFile, stat } from "node:fs/promises";
import ignore from "ignore";
import path from "node:path";
import { ingest, type SourceInfo } from "./ingest/index.js";
import type { GithubIngestOptions } from "./ingest/github.js";
import { buildCodeMap, indexCode, type CodeIndex, type CodeMap } from "./code/index.js";
import { classifyDoc, type Classification } from "./classify/classify.js";
import { buildDocGraph, type DocGraph, type PathStatus } from "./graph/docgraph.js";
import { buildProjectModel } from "./model/resolve.js";
import type { ProjectModel } from "./model/types.js";
import { verify, type Verification } from "./verify/index.js";
import { parseMarkdown } from "./parse/markdown.js";
import type { DocLink, ParsedDoc } from "./parse/types.js";
import type { DocReading } from "./reader/types.js";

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
  /** The model that read the docs, and how many it read (decision 019). Absent: rules only. */
  readBy?: { model: string; docs: number };
  source: SourceInfo;
  root: string;
  docs: ScannedDoc[];
  /** Docs and the explicit links between them. */
  graph: DocGraph;
  /** Features, components, requirements, … extracted from the docs and merged across them. */
  model: ProjectModel;
  /** Files, symbols, routes and config values read from the source code. */
  code: CodeIndex;
  /** The project read from its code alone: parts, imports between them, services (decision 028). */
  codeMap: CodeMap;
  /** What the docs say, checked against each other and against the code. */
  verification: Verification;
  /** Internal links whose target does not exist under the root. */
  brokenLinks: BrokenLink[];
  skipped: { path: string; reason: string }[];
}

/** A reading a model already made of a doc, if any. Must not send requests: scans stay fast. */
export type ReadingLookup = (doc: ScannedDoc & { content: string }) => Promise<DocReading | null>;

export type ScanOptions = GithubIngestOptions & {
  /** Readings to use for the model (decision 019), looked up once the docs are parsed. */
  readings?: () => Promise<ReadingLookup | null>;
  /** Keep a cloned GitHub checkout instead of deleting it after the scan. */
  keepClone?: boolean;
  /** Keep each doc's raw text on `ScannedDoc.content`. */
  includeContent?: boolean;
};

/** Ingest a local folder or GitHub repo, parse every doc and check internal links. */
export async function scan(input: string, options: ScanOptions = {}): Promise<ScanResult> {
  const ingested = await ingest(input, options);
  try {
    const read: (ScannedDoc & { content: string })[] = ingested.docs.map((d) => {
      const parsed = parseMarkdown(d.path, d.content);
      return { ...parsed, classification: classifyDoc(parsed, d.content), content: d.content };
    });
    const lookup = await options.readings?.();
    const readings = new Map<string, DocReading>();
    if (lookup)
      for (const d of read) {
        const r = await lookup(d);
        if (r) readings.set(d.path, r);
      }
    const docs: ScannedDoc[] = read.map((d) => {
      const doc = withReading(d, readings.get(d.path));
      if (options.includeContent) return doc;
      const { content: _content, ...rest } = doc;
      return rest;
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
    const model = buildProjectModel(docs, readings);
    const code = await indexCode(ingested.root, ingested.files);
    const codeMap = await buildCodeMap(ingested.root, code);
    const gitignored = await gitignoreMatcher(ingested.root, ingested.files);
    const repo = { present: ingested.present, gitignored };
    const verification = verify(docs, model, code, repo);

    const result: ScanResult = {
      ...(readings.size ? { readBy: readBy(readings) } : {}),
      source: ingested.source,
      root: ingested.root,
      docs,
      graph,
      model,
      code,
      codeMap,
      verification,
      brokenLinks,
      skipped: ingested.skipped,
    };
    internals.set(result, {
      rules: new Map(read.map((d) => [d.path, d.classification])),
      repo,
    });
    return result;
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

/** What a scan keeps to build its model again from new readings. */
const internals = new WeakMap<
  ScanResult,
  { rules: Map<string, Classification>; repo: Parameters<typeof verify>[3] }
>();

/** A doc as a model read it: the model's word on what kind of doc it is, unless rules are sure. */
function withReading<D extends ScannedDoc>(doc: D, reading: DocReading | undefined): D {
  const c = doc.classification;
  if (!reading?.kind || reading.kind === c.kind || c.confidence >= 0.9) return doc;
  return {
    ...doc,
    classification: {
      kind: reading.kind,
      confidence: 0.85,
      reasons: [`read as ${reading.kind} by ${reading.model}`, ...c.reasons],
    },
  };
}

function readBy(readings: Map<string, DocReading>): { model: string; docs: number } {
  const counts = new Map<string, number>();
  for (const r of readings.values()) counts.set(r.model, (counts.get(r.model) ?? 0) + 1);
  const model = [...counts].sort((a, b) => b[1] - a[1])[0]![0];
  return { model, docs: readings.size };
}

/**
 * The same scan with the project model built again from these readings: no files are read
 * again. Docs without a reading are read by rules, as before.
 */
export function remodel(result: ScanResult, readings: ReadonlyMap<string, DocReading>): ScanResult {
  const kept = internals.get(result);
  if (!kept) throw new Error("remodel needs a result from scan()");
  const docs = result.docs.map((d) =>
    withReading(
      { ...d, classification: kept.rules.get(d.path) ?? d.classification },
      readings.get(d.path),
    ),
  );
  const model = buildProjectModel(docs, readings);
  const verification = verify(docs, model, result.code, kept.repo);
  const { readBy: _readBy, ...rest } = result;
  const next: ScanResult = {
    ...rest,
    ...(readings.size ? { readBy: readBy(new Map(readings)) } : {}),
    docs,
    model,
    verification,
  };
  internals.set(next, kept);
  return next;
}
