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
// Ids from the time, so a turn asked now never shares one with a kept chat's.
let nextId = Date.now();
const running = new Map<number, AbortController>();
const listeners = new Set<() => void>();
const tell = () => {
  keep();
  for (const l of listeners) l();
};

/**
 * Chats. Each visit to a project starts a new one; a reload keeps the one it was in (the tab
 * remembers which). Earlier chats are kept in this browser, per project, to go back to. Only
 * finished answers are kept: one still coming in can't be picked up again.
 */
export interface AmroChat {
  id: string;
  /** When it was last asked in. */
  at: number;
  turns: AmroTurn[];
}
const CHATS_KEY = "forma.amroChats";
const CURRENT_KEY = "forma.amroChat";
const MAX_CHATS = 12;
let keptFor: string | null = null;
let chatId = "";
let chats: AmroChat[] = [];

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function readChats(project: string): AmroChat[] {
  try {
    const all = JSON.parse(localStorage.getItem(CHATS_KEY) ?? "{}") as Record<string, AmroChat[]>;
    const list = all[project];
    return Array.isArray(list) ? list.filter((c) => c && Array.isArray(c.turns)) : [];
  } catch {
    return [];
  }
}

function keep() {
  if (keptFor === null) return;
  const done = turns.filter((t) => t.run.status === "done");
  const others = chats.filter((c) => c.id !== chatId);
  const mine = chats.find((c) => c.id === chatId);
  chats = done.length
    ? [
        {
          id: chatId,
          at: done.length !== mine?.turns.length ? Date.now() : (mine?.at ?? Date.now()),
          turns: done,
        },
        ...others,
      ]
        .sort((a, b) => b.at - a.at)
        .slice(0, MAX_CHATS)
    : others;
  try {
    const all = JSON.parse(localStorage.getItem(CHATS_KEY) ?? "{}") as Record<string, AmroChat[]>;
    all[keptFor] = chats;
    localStorage.setItem(CHATS_KEY, JSON.stringify(all));
    sessionStorage.setItem(CURRENT_KEY, JSON.stringify({ project: keptFor, id: chatId }));
  } catch {
    // Without storage the chat lasts as long as the page.
  }
}

function stopAll() {
  for (const stop of running.values()) stop.abort();
  running.clear();
}

/** Amro's chats are the ones about `project`; the tab carries on the chat it was in, if any. */
export function amroFor(project: string) {
  if (keptFor === project) return;
  const first = keptFor === null;
  keptFor = project;
  chats = readChats(project);
  let current: string | null = null;
  try {
    const raw = JSON.parse(sessionStorage.getItem(CURRENT_KEY) ?? "null") as {
      project?: string;
      id?: string;
    } | null;
    if (raw?.project === project && raw.id) current = raw.id;
  } catch {
    // A new chat, then.
  }
  // Asked before the project was known, as from a link to the Ask page: it carries on here.
  const early = first ? turns : [];
  if (!early.length) stopAll();
  const found = current ? chats.find((c) => c.id === current) : undefined;
  chatId = found?.id ?? newId();
  turns = [...(found?.turns ?? []), ...early];
  nextId = Math.max(nextId, ...chats.flatMap((c) => c.turns.map((t) => t.id + 1)));
  tell();
}

/** A fresh chat; the one before stays in the list. */
export function newAmroChat() {
  stopAll();
  chatId = newId();
  turns = [];
  tell();
}

/** Carry on an earlier chat. */
export function openAmroChat(id: string) {
  const found = chats.find((c) => c.id === id);
  if (!found || id === chatId) return;
  stopAll();
  chatId = id;
  turns = found.turns;
  tell();
}

/** The chats to list, newest first, with the one open now marked. */
export interface ChatLine {
  id: string;
  first: string;
  count: number;
  at: number;
  current: boolean;
}
let lines: ChatLine[] = [];
function chatLines(): ChatLine[] {
  const list =
    chats.some((c) => c.id === chatId) || !turns.length
      ? chats
      : [{ id: chatId, at: Date.now(), turns }, ...chats];
  const next = list.map((c) => {
    const t = c.id === chatId ? turns : c.turns;
    return {
      id: c.id,
      first: t[0]?.question ?? "",
      count: t.length,
      at: c.at,
      current: c.id === chatId,
    };
  });
  // The same list while nothing changed, for useSyncExternalStore.
  if (JSON.stringify(next) !== JSON.stringify(lines)) lines = next;
  return lines;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useAmro = () => useSyncExternalStore(subscribe, () => turns);
export const useAmroChats = () => useSyncExternalStore(subscribe, chatLines);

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

/** Stop the answer being written; its question goes, as an idea's does when stopped. */
export function stopAmro() {
  const stopped = new Set(running.keys());
  stopAll();
  turns = turns.filter((t) => !stopped.has(t.id));
  tell();
}

/** Start over: another project is opening. Its own chats come with it (`amroFor`). */
export function forgetAmro() {
  newAmroChat();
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

const CALL = "forma:call-amro";

/** Open Amro's panel, wherever its corner is on this page. */
export const callAmro = () => window.dispatchEvent(new Event(CALL));

/** Run `open` whenever something on the page calls Amro. */
export function onAmroCalled(open: () => void): () => void {
  window.addEventListener(CALL, open);
  return () => window.removeEventListener(CALL, open);
}
