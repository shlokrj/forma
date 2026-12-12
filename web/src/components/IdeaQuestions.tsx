import { useId, useState } from "react";
import { MAX_ANSWER } from "../../../src/idea/types";
import type { IdeaAnswer } from "../api";
import { answerTo } from "../ideaDraft";
import { cx } from "./DocMapView";

interface Question {
  ask: string;
  why: string;
  options: string[];
}

/**
 * What an idea leaves open, one question at a time, stepped through like a tour. Every question is
 * laid out side by side, so the card is as tall as the longest and its buttons stay put.
 */
export function IdeaQuestions({
  questions,
  answers,
  onAnswer,
  onDone,
}: {
  questions: Question[];
  answers: IdeaAnswer[];
  onAnswer: (ask: string, answer: string) => void;
  /** On from the last one. */
  onDone: () => void;
}) {
  const answered = (q: Question) => !!answerTo(answers, q.ask).trim();
  // Starts at the first one still open.
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      questions.findIndex((q) => !answered(q)),
    ),
  );
  const index = Math.min(at, questions.length - 1);
  const last = index === questions.length - 1;
  const next = () => (last ? onDone() : setAt(index + 1));
  return (
    <section
      className="idea-card idea-slider"
      aria-label="Questions"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === "ArrowRight" && !last) setAt(index + 1);
        else if (e.key === "ArrowLeft" && index > 0) setAt(index - 1);
      }}
    >
      <ol className="tour-progress">
        {questions.map((q, i) => (
          <li key={q.ask}>
            <button
              type="button"
              className={cx(i === index ? "is-current" : answered(q) && "is-done")}
              aria-label={`Question ${i + 1}: ${q.ask}${answered(q) ? " Answered." : ""}`}
              aria-current={i === index ? "step" : undefined}
              title={q.ask}
              onClick={() => setAt(i)}
            />
          </li>
        ))}
      </ol>
      <div className="idea-slides">
        <div className="idea-track" style={{ transform: `translateX(${-100 * index}%)` }}>
          {questions.map((q, i) => (
            <Slide
              key={q.ask}
              {...q}
              here={i === index}
              answer={answerTo(answers, q.ask)}
              onAnswer={(a) => onAnswer(q.ask, a)}
              onNext={next}
            />
          ))}
        </div>
      </div>
      <footer className="tour-nav">
        <button
          type="button"
          className="btn"
          disabled={index === 0}
          onClick={() => setAt(index - 1)}
        >
          Back
        </button>
        <span className="tour-count" aria-live="polite">
          {index + 1} of {questions.length}
        </span>
        <button type="button" className="btn btn-ink" onClick={next}>
          {last ? "Pick the files" : answered(questions[index]!) ? "Next" : "Skip"}
        </button>
      </footer>
    </section>
  );
}

function Slide({
  ask,
  why,
  options,
  here,
  answer,
  onAnswer,
  onNext,
}: Question & {
  here: boolean;
  answer: string;
  onAnswer: (answer: string) => void;
  onNext: () => void;
}) {
  const id = useId();
  return (
    <div className={cx("idea-slide", here && "is-here")} inert={!here}>
      <h2>
        <label htmlFor={id}>{ask}</label>
      </h2>
      <p>{why}</p>
      {options.length > 0 && (
        <div className="idea-options">
          {options.map((o) => (
            <button
              key={o}
              type="button"
              className="idea-chip"
              aria-pressed={answer === o}
              onClick={() => onAnswer(answer === o ? "" : o)}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      <input
        id={id}
        value={options.includes(answer) ? "" : answer}
        maxLength={MAX_ANSWER}
        onChange={(e) => onAnswer(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && answer.trim() && onNext()}
        placeholder={options.length ? "Or say it yourself" : "Your answer"}
        autoComplete="off"
      />
    </div>
  );
}
