import type { Screen } from "./onScreen";
import type {
  AgentEvent,
  AgentStatus,
  AskResult,
  ConnectPayload,
  DocPayload,
  FilePayload,
  IdeaAnswer,
  IdeaForm,
  IdeaTurn,
  InfoPayload,
  GithubRepo,
  GithubStatus,
  History,
  HistoryCommit,
  HistoryPayload,
  Person,
  QuestionsPayload,
  ReposPayload,
  ReadingStatus,
  ScanEvent,
  ScanPayload,
  StartPayload,
  ProgressPayload,
} from "../../src/server/server";

export type {
  ConnectPayload,
  StartPayload,
  ProgressPayload,
  AgentEvent,
  AgentStatus,
  AskResult,
  DocPayload,
  FilePayload,
  GithubRepo,
  GithubStatus,
  History,
  HistoryCommit,
  Person,
  IdeaAnswer,
  IdeaForm,
  QuestionsPayload,
  ReadingStatus,
  ScanEvent,
  ScanPayload,
};
export type {
  IdeaFile,
  IdeaPart,
  IdeaFeature,
  IdeaQuestion,
  IdeaSuggestion,
  IdeaTurn,
} from "../../src/idea/types";
export type { Answer, AnswerGroup, AnswerItem, Query, Target } from "../../src/query/types";
export type { Evidence, Finding, VerifyStatus } from "../../src/verify/types";
export type { DocKind } from "../../src/classify/classify";
export type { DocCheck, DocsCheck, IdeaInDocs, Landed } from "../../src/idea/handoff";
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
/** Whether this Forma is a hosted site, which opens GitHub links only. Asked once. */
let info: Promise<InfoPayload> | null = null;
export const fetchInfo = () =>
  (info ??= request<InfoPayload>("/api/info").catch(() => {
    // Unanswered, as while a hosted server wakes up: ask again next time, and meanwhile judge by
    // the address. Only a page on this computer can open its folders.
    info = null;
    return { hosted: !onThisComputer(location.hostname), given: false };
  }));

/** Whether a page's host is this computer, where Forma can open folders. */
export function onThisComputer(host: string): boolean {
  return /^(localhost|127(\.\d{1,3}){3}|\[::1\]|::1)$/i.test(host);
}

/** The lines that connect a coding agent to Forma's MCP server (decision 045). */
let connect: Promise<ConnectPayload> | null = null;
export const fetchConnect = () =>
  (connect ??= request<ConnectPayload>("/api/idea/connect").catch((err: unknown) => {
    connect = null;
    throw err;
  }));

/** Writes the idea into a folder on this computer, for an agent opened there. */
export const startIdea = (folder: string, idea: unknown, replace = false) =>
  request<StartPayload>("/api/idea/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ folder, idea, replace }),
  });

/** How the agent is getting on in the folder an idea was started in. */
export const ideaProgress = (folder: string, signal?: AbortSignal) =>
  request<ProgressPayload>("/api/idea/progress", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ folder }),
    ...(signal && { signal }),
  });

/** The system's folder dialog, opened by the server. Null when nothing was chosen. */
export const pickFolder = () =>
  request<{ path: string | null }>("/api/pick-folder", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
export const openProject = (input: string, signal?: AbortSignal) =>
  request<ScanPayload>("/api/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input }),
    ...(signal && { signal }),
  });

/** Whether a language model is connected, and which. */
/** Private repos (decision 033): this visitor's GitHub sign-in, never its token. */
export const fetchGithub = () => request<GithubStatus>("/api/github");
const postJson = <T>(url: string, body: unknown) =>
  request<T>(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
export const connectGithubToken = (token: string) =>
  postJson<GithubStatus>("/api/github/token", { token });
export const signOutGithub = () => postJson<GithubStatus>("/api/github/sign-out", {});
/** Where "Continue with GitHub" goes: the server sends it on to GitHub. */
/** The open project's commits and who made them (decision 035); null outside git. */
export const fetchHistory = () => request<HistoryPayload>("/api/history").then((x) => x.history);
/** The repos this visitor's sign-in can read, the most recently pushed first. */
export const fetchRepos = (fresh = false) =>
  request<ReposPayload>(`/api/github/repos${fresh ? "?fresh=1" : ""}`).then((x) => x.repos);
export const GITHUB_SIGN_IN = "/api/github/sign-in";

export const fetchAgentStatus = () => request<AgentStatus>("/api/agent");

/** Give an idea form. Needs no open project, and the server keeps nothing. */
export const shapeIdea = (text: string, answers: IdeaAnswer[], signal: AbortSignal) =>
  request<IdeaForm>("/api/idea", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, answers }),
    signal,
  });

/** Ask about an idea, as it is now. */
export const askIdea = (
  about: {
    text: string;
    answers: IdeaAnswer[];
    features: IdeaForm["features"];
    parts: IdeaForm["parts"];
    question: string;
    earlier: Pick<IdeaTurn, "question" | "answer">[];
    files?: { path: string; why: string }[];
    rules?: { file: string; text: string }[];
    open?: { ask: string; options: string[] }[];
  },
  signal: AbortSignal,
) =>
  request<IdeaTurn>("/api/idea/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(about),
    signal,
  });

/** Ask the agent; `onEvent` hears each step and then the answer, as they come. */
export async function askAgent(
  question: string,
  history: { question: string; answer: string }[],
  onEvent: (e: AgentEvent) => void,
  signal: AbortSignal,
  /** What is on screen, so "explain this" means it (decision 030). */
  screen?: Screen | null,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/agent/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, history, ...(screen ? { screen } : {}) }),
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
