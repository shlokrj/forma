import type {
  AgentEvent,
  AgentStatus,
  AskResult,
  DocPayload,
  FilePayload,
  QuestionsPayload,
  ScanEvent,
  ScanPayload,
} from "../../src/server/server";

export type {
  AgentEvent,
  AgentStatus,
  AskResult,
  DocPayload,
  FilePayload,
  QuestionsPayload,
  ScanEvent,
  ScanPayload,
};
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
/** The system's folder dialog, opened by the server. Null when nothing was chosen. */
export const pickFolder = () =>
  request<{ path: string | null }>("/api/pick-folder", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
export const openProject = (input: string) =>
  request<ScanPayload>("/api/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input }),
  });

export const fetchAgent = () => request<AgentStatus>("/api/agent");
/** Connect a model: check the provider answers with this key, and keep it. `null` forgets it. */
export const setupAgent = (body: { provider: string | null; apiKey?: string; model?: string }) =>
  request<AgentStatus>("/api/agent/setup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** Ask the agent; `onEvent` hears each step and then the answer, as they come. */
export async function askAgent(
  question: string,
  history: { question: string; answer: string }[],
  onEvent: (e: AgentEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/agent/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, history }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) return;
    throw new Error(
      "Forma's server is not responding. Check that `forma serve` is still running.",
      {
        cause: err,
      },
    );
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(body?.error ?? `The server answered ${res.status}.`, body?.code);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (line) onEvent(JSON.parse(line) as AgentEvent);
    }
  }
}
