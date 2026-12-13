import { useEffect, useMemo, useRef, useState } from "react";
import { askAmro, forgetAmro, useAmro, useAmroMood } from "../amro";
import type { ModelIndex } from "../model";
import { onScreen, useShown } from "../onScreen";
import type { Route } from "../route";
import { AgentAnswer } from "./AgentAnswer";
import { AmroBlob } from "./AmroBlob";
import { cx } from "./DocMapView";
import { isTyping } from "./Shortcuts";

interface Props {
  route: Route;
  ix: ModelIndex;
  codeIx: ModelIndex | null;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
}

const icon = (d: string) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
  </svg>
);

/**
 * Amro in the corner of every project view (decision 030): ask about the project, or about what is
 * on screen. The panel opens out of the blob and keeps its size, so nothing on the page moves.
 */
export function Amro({ route, ix, codeIx, navigate }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const turns = useAmro();
  const shown = useShown();
  const here = useMemo(() => onScreen(route, shown, ix, codeIx), [route, shown, ix, codeIx]);
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const launch = useRef<HTMLButtonElement>(null);

  const last = turns.at(-1);
  const mood = useAmroMood(turns);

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

  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);

  // The newest answer stays in view as it comes in.
  useEffect(() => {
    const el = body.current;
    if (el && open) el.scrollTop = el.scrollHeight;
  }, [turns, open]);

  // The Ask page is Amro, whole: the corner gives way to it.
  if (route.view === "ask") return null;

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    setDraft("");
    askAmro(text, here.screen, here.subject);
  };

  const close = () => {
    setOpen(false);
    launch.current?.focus({ preventScroll: true });
  };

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
          <AmroBlob size={30} mood={mood} />
          <div className="amro-who">
            <h2>Amro</h2>
            <p className="amro-seeing" title={here.place}>
              {here.subject ? (
                <>
                  Looking at <b>{here.subject}</b>
                </>
              ) : (
                <>Looking at {here.place}</>
              )}
            </p>
          </div>
          <button
            type="button"
            className="amro-icon"
            onClick={() => {
              const q = last?.question;
              setOpen(false);
              navigate({ view: "ask", q: q ?? null, entity: null });
            }}
            title="Open Amro's page"
            aria-label="Open Amro's page"
          >
            {icon("M9.5 3.5h3v3M12.5 3.5 8 8M6.5 4.5h-3v8h8v-3")}
          </button>
          {turns.length > 0 && (
            <button
              type="button"
              className="amro-icon"
              onClick={forgetAmro}
              title="Start over"
              aria-label="Start over"
            >
              {icon("M3.5 8a4.5 4.5 0 1 0 1.3-3.2M3.5 3v2.5H6")}
            </button>
          )}
          <button type="button" className="amro-icon" onClick={close} aria-label="Close Amro">
            {icon("M4 4l8 8M12 4l-8 8")}
          </button>
        </header>

        <div className="amro-body-scroll" ref={body}>
          {!turns.length ? (
            <div className="amro-hello">
              <p>
                I'm Amro. Ask me about this project, or about what's on your screen and I'll explain
                it with the lines it comes from.
              </p>
            </div>
          ) : (
            <ol className="amro-turns">
              {turns.map((t) => (
                <li key={t.id} className="amro-turn">
                  <p className="amro-q">
                    {t.question}
                    {t.about && !t.question.toLowerCase().includes(t.about.toLowerCase()) && (
                      <span className="amro-about">about {t.about}</span>
                    )}
                  </p>
                  <AgentAnswer run={t.run} onOpen={(doc, line) => navigate({ doc, line })} />
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="amro-foot">
          <ul className="amro-chips" aria-label="Try asking">
            {here.suggestions.slice(0, 3).map((q) => (
              <li key={q}>
                <button
                  type="button"
                  className="idea-chip"
                  onClick={() => ask(q)}
                  disabled={last?.run.status === "running"}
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
              placeholder={here.subject ? `Ask about ${here.subject}` : "Ask Amro"}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              autoComplete="off"
            />
            <button
              type="submit"
              className="amro-send"
              disabled={!draft.trim() || last?.run.status === "running"}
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
          {here.subject ? (
            <>
              Ask about <b>{here.subject}</b>
            </>
          ) : (
            "Ask Amro"
          )}
          <kbd>A</kbd>
        </span>
      </button>
    </div>
  );
}
