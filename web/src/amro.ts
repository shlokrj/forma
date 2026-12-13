import { useEffect, useState, useSyncExternalStore } from "react";
import { askAgent } from "./api";
import type { AgentRun } from "./components/AgentAnswer";
import type { Screen } from "./onScreen";

/**
 * Amro's conversation (decision 030): one for the open project, shared by the corner panel and
 * the Ask page, so a question asked in one is answered in the other.
 */
export interface AmroTurn {
  id: number;
  question: string;
  /** What was on screen when it was asked: "Core scanner and CLI". */
  about: string | null;
  run: AgentRun;
}

let turns: AmroTurn[] = [];
let nextId = 1;
const running = new Map<number, AbortController>();
const listeners = new Set<() => void>();
const tell = () => {
  keep();
  for (const l of listeners) l();
};

/**
 * The conversation is kept for the tab, per project, so a reload doesn't lose it. Only finished
 * answers are kept: one still coming in can't be picked up again.
 */
const KEEP_KEY = "forma.amro";
let keptFor: string | null = null;
function keep() {
  if (keptFor === null) return;
  try {
    const done = turns.filter((t) => t.run.status === "done");
    sessionStorage.setItem(KEEP_KEY, JSON.stringify({ project: keptFor, turns: done }));
  } catch {
    // Without storage it lasts as long as the page.
  }
}

/** Amro's conversation is the one about `project`: the kept one, if this tab had it open. */
export function amroFor(project: string) {
  if (keptFor === project) return;
  keptFor = project;
  let kept: AmroTurn[] = [];
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEEP_KEY) ?? "null") as {
      project?: string;
      turns?: AmroTurn[];
    } | null;
    if (raw?.project === project && Array.isArray(raw.turns)) kept = raw.turns;
  } catch {
    // Nothing kept, or nothing readable: start fresh.
  }
  for (const stop of running.values()) stop.abort();
  running.clear();
  turns = kept;
  nextId = Math.max(0, ...kept.map((t) => t.id)) + 1;
  tell();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useAmro = () => useSyncExternalStore(subscribe, () => turns);

function update(id: number, change: (r: AgentRun) => AgentRun) {
  turns = turns.map((t) => (t.id === id ? { ...t, run: change(t.run) } : t));
  tell();
}

/**
 * Ask Amro. The same question asked again right after, as when the panel opens the Ask page,
 * gets the answer already there rather than a second one.
 */
export function askAmro(question: string, screen: Screen | null, about: string | null): AmroTurn {
  const last = turns.at(-1);
  if (last && last.question === question && last.run.status !== "error") return last;
  const turn: AmroTurn = {
    id: nextId++,
    question,
    about,
    run: { status: "running", steps: [] },
  };
  const history = turns
    .filter((t) => t.run.status === "done" && t.run.answer)
    .slice(-3)
    .map((t) => ({ question: t.question, answer: t.run.answer! }));
  turns = [...turns, turn].slice(-20);
  tell();

  const stop = new AbortController();
  running.set(turn.id, stop);
  const steps: string[] = [];
  askAgent(
    question,
    history,
    (e) => {
      if (e.type === "start")
        update(turn.id, (r) => ({ ...r, model: e.model, provider: e.provider }));
      else if (e.type === "step") {
        steps.push(e.label);
        update(turn.id, (r) => ({ ...r, steps: [...steps] }));
      } else if (e.type === "answer") {
        update(turn.id, (r) => ({ ...r, status: "done", answer: e.text, left: e.left }));
      } else update(turn.id, (r) => ({ ...r, status: "error", error: e.message }));
    },
    stop.signal,
    screen,
  )
    .catch((err: Error) => {
      if (!stop.signal.aborted)
        update(turn.id, (r) => ({ ...r, status: "error", error: err.message }));
    })
    .finally(() => {
      running.delete(turn.id);
      // The stream can end without an answer, as when the server stops halfway.
      const t = turns.find((x) => x.id === turn.id);
      if (t?.run.status === "running" && !stop.signal.aborted)
        update(turn.id, (r) => ({
          ...r,
          status: "error",
          error: "The answer stopped halfway. Ask again.",
        }));
    });
  return turn;
}

/** Start over: a new project, or the person asks for a clean slate. */
export function forgetAmro() {
  for (const stop of running.values()) stop.abort();
  running.clear();
  turns = [];
  tell();
}

export type Mood = "idle" | "listening" | "thinking" | "happy" | "puzzled";

/** How Amro looks: thinking while it answers, pleased just after, puzzled when it couldn't. */
export function moodOf(all: AmroTurn[], justDone: boolean): Mood {
  const last = all.at(-1);
  if (!last) return "idle";
  if (last.run.status === "running") return "thinking";
  if (last.run.status === "error") return "puzzled";
  return justDone ? "happy" : "idle";
}

/** True for a moment after `done` names a new answer: Amro beams. */
export function useBeaming(done: string | number | null): boolean {
  const [beaming, setBeaming] = useState<string | number | null>(null);
  useEffect(() => {
    if (done === null) return;
    setBeaming(done);
    const t = setTimeout(() => setBeaming(null), 2400);
    return () => clearTimeout(t);
  }, [done]);
  return done !== null && beaming === done;
}

/** Amro's mood now: pleased for a moment after each answer lands. */
export function useAmroMood(all: AmroTurn[]): Mood {
  const last = all.at(-1);
  const beaming = useBeaming(last?.run.status === "done" ? last.id : null);
  return moodOf(all, beaming);
}

/** Amro's mood over an idea, whose answers come whole rather than as steps. */
export function useIdeaMood(busy: boolean, error: string | null, answers: number): Mood {
  // The count is only an answer once one has come while this page was open.
  const [first] = useState(answers);
  const beaming = useBeaming(answers > first ? answers : null);
  if (busy) return "thinking";
  if (error) return "puzzled";
  return beaming ? "happy" : "idle";
}

/** The turn that asked this question, unless it failed. */
export const turnFor = (question: string) =>
  turns.findLast((t) => t.question === question && t.run.status !== "error");

const CALL = "forma:call-amro";

/** Open Amro's panel, wherever its corner is on this page. */
export const callAmro = () => window.dispatchEvent(new Event(CALL));

/** Run `open` whenever something on the page calls Amro. */
export function onAmroCalled(open: () => void): () => void {
  window.addEventListener(CALL, open);
  return () => window.removeEventListener(CALL, open);
}
