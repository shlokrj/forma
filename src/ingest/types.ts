/** Where a set of documents came from. */
export type SourceInfo =
  | { type: "local"; root: string }
  | {
      type: "github";
      url: string;
      owner: string;
      repo: string;
      ref?: string;
      commit?: string;
      /** Read at a commit the link named, so it never changes. */
      pinned?: boolean;
      /** Sub-folder of the repo that was scanned, if not the whole repo. */
      subpath?: string;
      /** Read with someone's GitHub sign-in, as GitHub said it is private (decision 033). */
      private?: boolean;
    };

/** One Markdown (or agent-instruction) file found during ingestion. */
export interface IngestedDoc {
  /** Path relative to the source root, always with `/` separators. */
  path: string;
  /** Absolute path on disk. */
  absolutePath: string;
  /** Raw file contents (UTF-8). */
  content: string;
  /** Size in bytes. */
  size: number;
}

export interface IngestResult {
  source: SourceInfo;
  /** Absolute path of the folder that was walked. */
  root: string;
  /** Docs sorted by path. */
  docs: IngestedDoc[];
  /** Every file the walk did not ignore (docs included), sorted. Paths only: nothing is read. */
  files: string[];
  /** Files that matched but were skipped, with a reason. */
  skipped: { path: string; reason: string }[];
  /**
   * Files in test fixture folders: not read as the project's docs or code, but they are there,
   * so a doc that names one is not wrong.
   */
  present?: string[];
}
