import type {
  AskResult,
  DocPayload,
  FilePayload,
  QuestionsPayload,
  ScanEvent,
  ScanPayload,
} from "../../src/server/server";

export type { AskResult, DocPayload, FilePayload, QuestionsPayload, ScanEvent, ScanPayload };
export type { Answer, AnswerGroup, AnswerItem, Query, Target } from "../../src/query/types";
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

/** An error the server explained, with its code when it gave one ("no-project"). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("Forma's server is not responding. Check that `forma serve` is still running.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(body?.error ?? `The server answered ${res.status}.`, body?.code);
  }
  return (await res.json()) as T;
}

export const fetchScan = () => request<ScanPayload>("/api/scan");
export const rescan = () => request<ScanPayload>("/api/rescan", { method: "POST" });
export const fetchDoc = (path: string) =>
  request<DocPayload>(`/api/doc?path=${encodeURIComponent(path)}`);
export const fetchFile = (path: string) =>
  request<FilePayload>(`/api/file?path=${encodeURIComponent(path)}`);
export const fetchAnswer = (q: string) => request<AskResult>(`/api/ask?q=${encodeURIComponent(q)}`);
export const fetchQuestions = () => request<QuestionsPayload>("/api/questions");
export const openProject = (input: string) =>
  request<ScanPayload>("/api/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input }),
  });
