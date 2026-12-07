import type { DocPayload, FilePayload, ScanEvent, ScanPayload } from "../../src/server/server";

export type { DocPayload, FilePayload, ScanEvent, ScanPayload };
export type { Evidence, Finding, VerifyStatus } from "../../src/verify/types";
export type { DocKind } from "../../src/classify/classify";
export type {
  DocGraph,
  DocNode,
  EdgeLink,
  FileNode,
  GraphEdge,
  GraphNode,
  MissingNode,
} from "../../src/graph/docgraph";
export type { Section, SourceAnchor } from "../../src/parse/types";
export type {
  DesignToken,
  Entity,
  EntitySource,
  EntityType,
  EventItem,
  Fact,
  ProjectModel,
  Relation,
  RelationType,
  WorkStatus,
} from "../../src/model/types";
export type { SourceInfo } from "../../src/ingest/types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("Forma's server is not responding. Check that `forma serve` is still running.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `The server answered ${res.status}.`);
  }
  return (await res.json()) as T;
}

export const fetchScan = () => request<ScanPayload>("/api/scan");
export const rescan = () => request<ScanPayload>("/api/rescan", { method: "POST" });
export const fetchDoc = (path: string) =>
  request<DocPayload>(`/api/doc?path=${encodeURIComponent(path)}`);
export const fetchFile = (path: string) =>
  request<FilePayload>(`/api/file?path=${encodeURIComponent(path)}`);
