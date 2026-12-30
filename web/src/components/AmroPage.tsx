import { useEffect, useRef, useState, type ReactNode } from "react";
import { ago } from "../ago";
import type { Mood } from "../amro";
import { AmroBlob } from "./AmroBlob";
import { Lines } from "./Lines";
import { StartList, type StartItem } from "./StartBox";
import { Icon } from "./Icon";

/** One question in a chat, and what is shown for it. */
export interface PageTurn {
  key: string | number;
  question: string;
  body: ReactNode;
}

/** A chat to go back to. */
export interface PageChat {
  id: string;
  first: string;
  count: number;
  at: number;
  current: boolean;
}

/**
 * Amro's page, the same for a project and an idea: a heading, the field, a few questions to start
 * with, then one card of a fixed size that shows a question and its answer at a time (Back and
 * Next go through this chat), and the chats, a new one each visit, to go back to.
 */
export function AmroPage({
  title,
  lines,
  mood,
  placeholder,
  note,
  starters,
  disabled,
  busy,
  intro,
  turns,
  onAsk,
  chats,
  onNewChat,
  onOpenChat,
  asked,
  onShow,
  onStop,
  maxLength = 500,
  children,
}: {
  title: string;
  lines: string[];
  mood: Mood;
  placeholder: string;
  /** Under the field: who reads it, or what went wrong. */
  note: ReactNode;
  starters: string[];
  /** Nothing can be asked. */
  disabled?: boolean;
  /** A question is being answered: no other until it is. */
  busy: boolean;
  /** What the card shows before anything is asked. */
  intro: { title: string; body: ReactNode };
  turns: PageTurn[];
  onAsk: (question: string) => void;
  chats: PageChat[];
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  /** The question to show, when the page was opened at one (a link, or the corner panel). */
  asked?: string;
  /** The question shown changed, by Back, Next or a new one: "" for the intro. */
  onShow?: (question: string) => void;
  /** Stop the answer being written. */
  onStop?: () => void;
  maxLength?: number;
  /** More about the question shown, under the card. */
  children?: ReactNode;
}) {
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Page 0 is the intro; each question is a page after it. A new one is shown as it is asked.
  const [at, setAt] = useState(() => {
    const i = asked ? turns.findLastIndex((t) => t.question === asked) : -1;
    return i >= 0 ? i + 1 : turns.length;
  });
  const [seen, setSeen] = useState(turns);
  if (seen !== turns) {
    setSeen(turns);
    if (turns.length !== seen.length || turns[0]?.key !== seen[0]?.key) {
      setAt(turns.length);
      if (turns.at(-1)?.question === draft.trim()) setDraft("");
    }
  }
  useEffect(() => {
    if (!asked) input.current?.focus({ preventScroll: true });
  }, [asked]);
  const turn = turns[at - 1];
  const showing = turn?.question ?? "";
  const told = useRef(onShow);
  told.current = onShow;
  useEffect(() => {
    told.current?.(showing);
  }, [showing]);

  const ask = (q: string) => {
    const text = q.trim();
    if (!text || busy || disabled) return;
    setDraft(text);
    onAsk(text);
  };

  const chatItems: StartItem[] = chats.map((c) => ({
    key: c.id,
    name: c.first || "New chat",
    note: c.current
      ? c.count
        ? `This chat, ${c.count} ${c.count === 1 ? "question" : "questions"}`
        : "This chat"
      : `${c.count} ${c.count === 1 ? "question" : "questions"}, ${ago(new Date(c.at).toISOString())}`,
    here: c.current,
    go: () => onOpenChat(c.id),
  }));

  return (
    <>
      <header className="checks-head amro-page-head">
        <AmroBlob size={72} mood={mood} named />
        <div>
          <h1>{title}</h1>
          <p>
            <Lines of={lines} />
          </p>
        </div>
      </header>
      <form
        className="ask-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
      >
        <div className="ask-row">
          <input
            ref={input}
            className="ask-input"
            type="text"
            aria-label="Your question"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            maxLength={maxLength}
          />
          <button
            type="submit"
            className="btn ask-submit"
            disabled={!draft.trim() || busy || disabled}
          >
            Ask
          </button>
        </div>
      </form>
      <p className="idea-ask-note">{note}</p>
      <div className="idea-options idea-starters">
        {starters.map((q) => (
          <button
            key={q}
            type="button"
            className="idea-chip"
            disabled={busy || disabled}
            onClick={() => ask(q)}
          >
            <Icon name="ask" size={14} />
            {q}
          </button>
        ))}
      </div>

      <section className="idea-card idea-ask-panel amro-card" aria-label="Questions and answers">
        <div key={turn?.key ?? "intro"} className="idea-ask-page" tabIndex={0} aria-live="polite">
          <h2>{turn ? turn.question : intro.title}</h2>
          {turn ? turn.body : intro.body}
        </div>
        {/* The same footer as the questions and the tours: Back, where you are, Next. */}
        <footer className="tour-nav">
          <button type="button" className="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>
            Back
          </button>
          <span className="tour-count" aria-live="polite">
            {turn ? `${at} of ${turns.length}` : turns.length ? "Start" : "Nothing yet"}
          </span>
          {/* While an answer is being written, Stop takes Next's place, so nothing moves. */}
          {busy && onStop && at === turns.length ? (
            <button type="button" className="btn" onClick={onStop}>
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ink"
              disabled={at === turns.length}
              onClick={() => setAt(at + 1)}
            >
              Next
            </button>
          )}
        </footer>
      </section>

      <div className="amro-chats">
        <StartList
          title="Chats"
          action={{ label: "New chat", go: onNewChat, disabled: !turns.length || busy }}
          items={chatItems}
          empty="Your questions are kept here, a chat for each visit"
        />
      </div>

      {children}
    </>
  );
}
