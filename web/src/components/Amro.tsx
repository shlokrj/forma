import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { askAmro, forgetAmro, onAmroCalled, useAmro, useAmroMood, type Mood } from "../amro";
import type { ModelIndex } from "../model";
import { onScreen, useShown } from "../onScreen";
import type { Route } from "../route";
import { AgentAnswer } from "./AgentAnswer";
import { AmroBlob } from "./AmroBlob";
import { cx } from "./DocMapView";
import { isTyping } from "./Shortcuts";
import { useDragScroll } from "../dragScroll";

const icon = (d: string) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
  </svg>
);

/** One question and its answer, as the panel shows them. */
export interface DockTurn {
  key: string | number;
  question: string;
  /** What was on screen when it was asked, when the question doesn't name it. */
  about?: string | null;
  answer: ReactNode;
  /** The answer as text, to copy, once it is whole. */
  copy?: string;
}

/** Copy one answer; the icon says it worked, nothing moves. */
function CopyAnswer({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className="amro-icon amro-copy"
      title={done ? "Copied" : "Copy the answer"}
      aria-label={done ? "Copied" : "Copy the answer"}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true))}
    >
      {icon(done ? "M3.5 8.5l3 3 6-7" : "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7")}
    </button>
  );
}

/**
 * Amro in the corner (decision 030): the blob, and the panel that opens out of it at a size that
 * never changes, so nothing on the page moves. What it is asked about, and how, is up to the page
 * it is on: a project or an idea.
 */
export function AmroDock({
  mood,
  seeing,
  hint,
  suggestions,
  turns,
  busy,
  disabled,
  note,
  onAsk,
  onPage,
  onClear,
  hello,
}: {
  mood: Mood;
  /** "Looking at …" */
  seeing: ReactNode;
  /** What the input and the blob's tip say: "Ask Amro about Core scanner and CLI". */
  hint: { text: string; strong?: string };
  suggestions: string[];
  turns: DockTurn[];
  busy: boolean;
  /** Nothing can be asked: no model for an idea. */
  disabled?: boolean;
  note?: ReactNode;
  onAsk: (question: string) => void;
  /** Amro's own page, where there is one. */
  onPage?: () => void;
  onClear?: () => void;
  hello: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const chips = useRef<HTMLUListElement>(null);
  /** How far back through the questions Up has gone; 0 is what is being written. */
  const back = useRef(0);
  useDragScroll(chips);

  // "a" calls Amro from anywhere; Esc sends it back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "a" || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // "Amro" in the page's words opens it too.
  useEffect(() => onAmroCalled(() => setOpen(true)), []);

  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);

  // The newest answer stays in view as it comes in.
  useEffect(() => {
    const el = body.current;
    if (el && open) el.scrollTop = el.scrollHeight;
  }, [turns, open]);

  const ask = (q: string) => {
    const text = q.trim();
    if (!text || busy || disabled) return;
    setDraft("");
    back.current = 0;
    onAsk(text);
  };
  const close = () => {
    setOpen(false);
    launch.current?.focus({ preventScroll: true });
  };
  const placeholder = hint.strong ? `${hint.text} ${hint.strong}` : hint.text;

  return (
    <div className={cx("amro-dock", open && "is-open")}>
      <section
        className="amro-panel"
        aria-label="Amro"
        aria-hidden={!open}
        inert={!open}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
      >
        <header className="amro-head">
          <div className="amro-who">
            <h2>Amro</h2>
            <p className="amro-seeing">{seeing}</p>
          </div>
          {/* Laid out always, and first, so the buttons beside it never move. */}
          {onClear && (
            <button
              type="button"
              className={cx("amro-icon", !turns.length && "is-idle")}
              onClick={onClear}
              disabled={!turns.length}
              aria-hidden={!turns.length}
              tabIndex={turns.length ? undefined : -1}
              title="Start over"
              aria-label="Start over"
            >
              {icon("M3.5 8a4.5 4.5 0 1 0 1.3-3.2M3.5 3v2.5H6")}
            </button>
          )}
          {onPage && (
            <button
              type="button"
              className="amro-icon"
              onClick={() => {
                setOpen(false);
                onPage();
              }}
              title="Open Amro's page"
              aria-label="Open Amro's page"
            >
              {icon("M9.5 3.5h3v3M12.5 3.5 8 8M6.5 4.5h-3v8h8v-3")}
            </button>
          )}
          <button type="button" className="amro-icon" onClick={close} aria-label="Close Amro">
            {icon("M4 4l8 8M12 4l-8 8")}
          </button>
        </header>

        <div className="amro-body-scroll" ref={body}>
          {!turns.length ? (
            <div className="amro-hello">
              <p>{hello}</p>
            </div>
          ) : (
            <ol className="amro-turns">
              {turns.map((t) => (
                <li key={t.key} className="amro-turn">
                  <p className="amro-q">
                    {t.question}
                    {t.about && !t.question.toLowerCase().includes(t.about.toLowerCase()) && (
                      <span className="amro-about">about {t.about}</span>
                    )}
                  </p>
                  {t.answer}
                  {t.copy && <CopyAnswer text={t.copy} />}
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="amro-foot">
          {note && <p className="amro-note">{note}</p>}
          <ul ref={chips} className="amro-chips" aria-label="Try asking">
            {suggestions.slice(0, 5).map((q) => (
              <li key={q}>
                <button
                  type="button"
                  className="idea-chip"
                  onClick={() => ask(q)}
                  disabled={busy || disabled}
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="amro-form"
            onSubmit={(e) => {
              e.preventDefault();
              ask(draft);
            }}
          >
            <input
              ref={input}
              className="amro-input"
              aria-label="Ask Amro"
              placeholder={placeholder}
              value={draft}
              onChange={(e) => {
                back.current = 0;
                setDraft(e.target.value);
              }}
              onKeyDown={(e) => {
                // Up and down go through what was asked before, as in a terminal.
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                const asked = [...new Set(turns.map((t) => t.question))].reverse();
                if (!asked.length || (e.key === "ArrowUp" && draft && !back.current)) return;
                e.preventDefault();
                const to = Math.max(
                  0,
                  Math.min(asked.length, back.current + (e.key === "ArrowUp" ? 1 : -1)),
                );
                back.current = to;
                setDraft(to ? asked[to - 1]! : "");
              }}
              maxLength={500}
              autoComplete="off"
              disabled={disabled}
            />
            <button
              type="submit"
              className="amro-send"
              disabled={!draft.trim() || busy || disabled}
              aria-label="Send"
            >
              {icon("M8 13V3.5M3.5 8 8 3.5 12.5 8")}
            </button>
          </form>
        </div>
      </section>

      <button
        ref={launch}
        type="button"
        className="amro-launch"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-label={open ? "Close Amro" : "Ask Amro"}
      >
        <AmroBlob size={56} mood={open && mood === "idle" ? "listening" : mood} named />
        <span className="amro-tip" aria-hidden="true">
          {hint.strong ? (
            <>
              {hint.text} <b>{hint.strong}</b>
            </>
          ) : (
            hint.text
          )}
          <kbd>A</kbd>
        </span>
      </button>
    </div>
  );
}

/** Amro in a project: it asks about the project, and about what is on screen. */
export function Amro({
  route,
  ix,
  codeIx,
  navigate,
}: {
  route: Route;
  ix: ModelIndex;
  codeIx: ModelIndex | null;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
}) {
  const turns = useAmro();
  const shown = useShown();
  const here = useMemo(() => onScreen(route, shown, ix, codeIx), [route, shown, ix, codeIx]);
  const mood = useAmroMood(turns);
  const last = turns.at(-1);

  // The Ask page is Amro, whole: the corner gives way to it.
  if (route.view === "ask") return null;

  return (
    <AmroDock
      mood={mood}
      seeing={
        here.subject ? (
          <>
            Looking at <b>{here.subject}</b>
          </>
        ) : (
          <>Looking at {here.place}</>
        )
      }
      hint={
        here.subject
          ? { text: "Ask Amro about", strong: here.subject }
          : { text: "Ask Amro about this project" }
      }
      suggestions={here.suggestions}
      busy={last?.run.status === "running"}
      turns={turns.map((t) => ({
        key: t.id,
        question: t.question,
        about: t.about,
        answer: <AgentAnswer run={t.run} onOpen={(doc, line) => navigate({ doc, line })} />,
        ...(t.run.status === "done" && t.run.answer && { copy: t.run.answer }),
      }))}
      onAsk={(q) => askAmro(q, here.screen, here.subject)}
      onPage={() => navigate({ view: "ask", q: last?.question ?? null, entity: null })}
      onClear={forgetAmro}
      hello="I'm Amro. Ask me about this project, or about what's on your screen, and I'll explain it with the lines it comes from."
    />
  );
}
