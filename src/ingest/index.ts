import { ingestGithub, parseGithubUrl, type GithubIngestOptions } from "./github.js";
import { ingestLocal } from "./local.js";
import type { IngestResult } from "./types.js";

export * from "./types.js";
export { ingestLocal, isDocPath, DEFAULT_IGNORED_DIRS } from "./local.js";
export { ingestGithub, isCommitRef, parseGithubUrl, remoteHead } from "./github.js";
export {
  readHistory,
  historyOf,
  parseLog,
  type History,
  type Person,
  type Commit,
} from "./history.js";

export interface Ingested extends IngestResult {
  /** Clean up anything ingestion created (for example a cloned repo). */
  dispose(): Promise<void>;
}

/** Ingest a local folder or a GitHub repo URL. */
export async function ingest(input: string, options: GithubIngestOptions = {}): Promise<Ingested> {
  if (parseGithubUrl(input)) return ingestGithub(input, options);
  const result = await ingestLocal(input, options);
  return { ...result, dispose: async () => {} };
}
