import { useEffect, useLayoutEffect, useRef } from "react";
import type { TourStep } from "../tour";
import { reduceMotion } from "./DocMapView";
import { SourceLink } from "./SourceLink";

interface Props {
  steps: TourStep[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onSource: (path: string, line: number) => void;
  /** What the tour is of, for screen readers. */
  label?: string;
}

/** The guided tour's caption: where we are, what it is, and the doc lines it comes from. */
export function TourCard({
  steps,
  index,
  onIndex,
  onClose,
  onSource,
  label = "Tour of the architecture",
}: Props) {
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const next = useRef<HTMLButtonElement>(null);

  // Arrow keys step through; the focus stays on Next so Enter keeps going.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight" && !last) onIndex(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, last, onIndex, onClose]);

  useEffect(() => next.current?.focus({ preventScroll: true }), []);

  // The card grows to the longest stop so far and stays that size, so Back and Next keep still.
  const body = useRef<HTMLDivElement>(null);
  const tallest = useRef(0);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const before = tallest.current;
    const now = (el.firstElementChild as HTMLElement).offsetHeight;
    if (now <= before) return;
    tallest.current = now;
    el.style.height = `${now}px`;
    if (before && !reduceMotion())
      el.animate([{ height: `${before}px` }, { height: `${now}px` }], {
        duration: 320,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
  }, [step.id]);

  return (
    <section className="tour" aria-label={label}>
      <header className="tour-head">
        <ol className="tour-progress">
          {steps.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                className={i < index ? "is-done" : i === index ? "is-current" : undefined}
                aria-label={`Step ${i + 1}: ${s.title}`}
                aria-current={i === index ? "step" : undefined}
                onClick={() => onIndex(i)}
              />
            </li>
          ))}
        </ol>
        <button type="button" className="panel-close" onClick={onClose} aria-label="End the tour">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" fill="none" />
          </svg>
        </button>
      </header>

      <div ref={body} className="tour-body" aria-live="polite">
        <div key={step.id} className="tour-stop">
          <h2>{step.title}</h2>
          <p className="tour-text">{step.text}</p>
          {step.quote && (
            <blockquote className="tour-quote">
              <p>{step.quote.text}</p>
              <SourceLink anchor={step.quote.anchor} onOpen={onSource} />
            </blockquote>
          )}
          {step.cite.length > 0 && (
            <p className="tour-cites">
              <span>From</span>
              {step.cite.map((a) => (
                <SourceLink key={`${a.path}:${a.startLine}`} anchor={a} onOpen={onSource} />
              ))}
            </p>
          )}
        </div>
      </div>

      <footer className="tour-nav">
        <button
          type="button"
          className="btn"
          onClick={() => onIndex(index - 1)}
          disabled={index === 0}
        >
          Back
        </button>
        <span className="tour-count">
          {index + 1} of {steps.length}
        </span>
        <button
          ref={next}
          type="button"
          className="btn btn-ink"
          onClick={() => (last ? onClose() : onIndex(index + 1))}
        >
          {last ? "Finish" : "Next"}
        </button>
      </footer>
    </section>
  );
}
