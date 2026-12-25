import { useEffect, useRef, useState } from "react";
import { MAX_ANSWER } from "../../../src/idea/types";
import type { IdeaAnswer } from "../api";
import { answerTo } from "../ideaDraft";

interface Question {
  ask: string;
  why: string;
  options: string[];
}

/**
 * Talk it through (phase 9): Amro asks what the idea leaves open, one question at a time, as a
 * conversation, with the likely answers to pick. What was said stays above as the chat goes on.
 * At the end, the idea can be shaped again with the answers, so the form fills in.
 */
export function IdeaTalk({
  questions,
  answers,
  onAnswer,
  changed,
  shaping,
  onShape,
  onDone,
}: {
  /** The questions still open when the talk began; the list holds still as they are answered. */
  questions: Question[];
  answers: IdeaAnswer[];
  onAnswer: (ask: string, answer: string) => void;
  /** The form was made before these answers. */
  changed: boolean;
  shaping: boolean;
  onShape: () => void;
  /** Stop talking: on to what is worth adding. */
  onDone: () => void;
}) {
  // Where the talk is: questions before it were answered or skipped here.
  const [at, setAt] = useState(0);
  const [words, setWords] = useState("");
  const talk = useRef<HTMLDivElement>(null);
  const q = questions[at];
  useEffect(() => {
    // What to answer with, or the way on, is always in view under the newest message.
    talk.current?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [at]);

  const say = (answer: string) => {
    if (!q) return;
    if (answer.trim()) onAnswer(q.ask, answer.trim());
    setWords("");
    setAt(at + 1);
  };

  return (
    <div className="idea-talk" ref={talk}>
      <ol className="idea-talk-log" aria-label="The talk so far">
        {questions.slice(0, at).map((p) => {
          const said = answerTo(answers, p.ask).trim();
          return (
            <li key={p.ask}>
              <p className="idea-talk-amro">{p.ask}</p>
              <p className={said ? "idea-talk-you" : "idea-talk-skip"}>{said || "Skipped"}</p>
            </li>
          );
        })}
        {q ? (
          <li key={q.ask} className="is-now">
            <p className="idea-talk-amro">
              {q.ask} <span className="muted">{q.why}</span>
            </p>
          </li>
        ) : (
          <li className="is-now">
            <p className="idea-talk-amro">
              That&rsquo;s everything I wanted to ask. Your answers are in the prompt already.
              {changed && " Shape the idea again with them, and its parts and files follow."}
            </p>
          </li>
        )}
      </ol>

      {q ? (
        <form
          className="idea-talk-answer"
          onSubmit={(e) => {
            e.preventDefault();
            say(words);
          }}
        >
          {q.options.length > 0 && (
            <div className="idea-options">
              {q.options.map((o) => (
                <button key={o} type="button" className="idea-chip" onClick={() => say(o)}>
                  {o}
                </button>
              ))}
            </div>
          )}
          <div className="idea-talk-row">
            <input
              value={words}
              maxLength={MAX_ANSWER}
              onChange={(e) => setWords(e.target.value)}
              placeholder={q.options.length ? "Or say it yourself" : "Your answer"}
              aria-label={q.ask}
              autoComplete="off"
            />
            <button type="submit" className="btn btn-ink" disabled={!words.trim()}>
              Answer
            </button>
            <button type="button" className="btn" onClick={() => say("")}>
              Skip
            </button>
          </div>
          <p className="muted idea-talk-count">
            {at + 1} of {questions.length}.{" "}
            <button type="button" className="link-btn" onClick={onDone}>
              Stop here
            </button>
          </p>
        </form>
      ) : (
        <div className="idea-talk-row">
          {changed && (
            <button type="button" className="btn btn-ink" disabled={shaping} onClick={onShape}>
              {shaping ? "Shaping it again…" : "Shape it again"}
            </button>
          )}
          <button type="button" className="btn" onClick={onDone}>
            See what&rsquo;s worth adding
          </button>
        </div>
      )}
    </div>
  );
}
