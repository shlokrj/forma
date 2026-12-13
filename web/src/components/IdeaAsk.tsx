import { useState } from "react";
import { applyEdits, followed, follows, type IdeaEdits } from "../../../src/idea/edits";
import { suggestByRules } from "../../../src/idea/suggest";
import { MAX_QUESTION } from "../../../src/idea/types";
import type { IdeaForm, IdeaSuggestion, IdeaTurn } from "../api";
import { useAgentStatus } from "../agentStatus";
import { useIdeaMood } from "../amro";
import { AmroBlob } from "./AmroBlob";
import { Busy } from "./Busy";
import { Lines } from "./Lines";

/** Worth asking of any idea. */
const STARTERS = [
  "What am I missing?",
  "What can wait until later?",
  "Is there a simpler way?",
  "What would make it stand out?",
];

/**
 * Suggestions for an idea, and a model to ask for more. What is offered and what was answered take
 * turns in one panel of a fixed size, so an answer moves nothing when it comes. A suggestion that
 * is taken up becomes one of the user's own edits, and the prompt has it at once.
 */
export function IdeaAsk({
  text,
  form: read,
  edits,
  onEdits,
  turns,
  onAsk,
  asking,
  error,
  onStop,
}: {
  text: string;
  /** As Forma read it, without the edits. */
  form: IdeaForm;
  edits: IdeaEdits;
  onEdits: (edits: IdeaEdits) => void;
  /** What was asked before, oldest first. */
  turns: IdeaTurn[];
  onAsk: (question: string) => void;
  /** The question being answered. */
  asking: string | null;
  error: string | null;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const status = useAgentStatus();
  const noModel = status !== null && !status.ready;
  const mood = useIdeaMood(!!asking, error, turns.length);
  // The first page is what Forma offers unasked; each answer is a page after it.
  const [at, setAt] = useState(turns.length);
  const [seen, setSeen] = useState(turns);
  if (seen !== turns) {
    setSeen(turns);
    setAt(turns.length);
    if (turns.at(-1)?.question === draft.trim()) setDraft("");
  }
  const turn = turns[at - 1];
  const offered = turn
    ? turn.suggestions
    : (read.suggestions ?? suggestByRules(text, read.features));
  const now = applyEdits(read, edits);

  const ask = (question: string) => {
    if (!question.trim() || asking || noModel) return;
    setDraft(question);
    onAsk(question.trim());
  };

  return (
    <>
      <header className="checks-head amro-page-head">
        <AmroBlob size={72} mood={mood} named />
        <div>
          <h1>Ask Amro about your idea</h1>
          <p>
            <Lines
              of={[
                "Add what fits, and the prompt has it at once.",
                "Ask about anything you're unsure of.",
              ]}
            />
          </p>
        </div>
      </header>
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
      >
        <div className="ask-row">
          <input
            className="ask-input"
            type="text"
            aria-label="Your question"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask Amro about your idea"
            autoComplete="off"
            maxLength={MAX_QUESTION}
          />
          <button
            type="submit"
            className="btn ask-submit"
            disabled={!draft.trim() || !!asking || noModel}
          >
            Ask
          </button>
        </div>
      </form>
      {error ? (
        <p className="idea-ask-note is-error" role="alert" title={error}>
          {error}
        </p>
      ) : (
        <p className="idea-ask-note">
          {noModel
            ? `${status.error ?? "No model is connected, so there is no one to ask."} The suggestions come from Forma's own rules.`
            : status && `${status.provider} (${status.model}) reads your idea and the question.`}
        </p>
      )}
      <div className="idea-options idea-starters">
        {STARTERS.map((q) => (
          <button
            key={q}
            type="button"
            className="idea-chip"
            disabled={!!asking || noModel}
            onClick={() => ask(q)}
          >
            {q}
          </button>
        ))}
      </div>

      <section className="idea-card idea-ask-panel" aria-label="Suggestions and answers">
        {asking ? (
          <Busy title={asking} note="Reading your idea as it is now." onStop={onStop} />
        ) : (
          <>
            <div key={at} className="idea-ask-page" tabIndex={0} aria-live="polite">
              <h2>{turn ? turn.question : "Worth adding"}</h2>
              <p>
                {turn ? turn.answer : "Things your idea doesn't mention. Add the ones that fit."}
              </p>
              {offered.length > 0 && (
                <ul>
                  {offered.map((s) => (
                    <Suggestion
                      key={s.name}
                      suggestion={s}
                      on={follows(now, s)}
                      onToggle={(on) => onEdits(followed(read, edits, s, on))}
                    />
                  ))}
                </ul>
              )}
              {turn && (
                <p className="muted">
                  Answered by <span title={`${turn.by.provider}, ${turn.by.model}`}>Amro</span>.
                </p>
              )}
            </div>
            <footer className="start-foot">
              <span className="start-hint">
                {turn
                  ? `Question ${at} of ${turns.length}`
                  : turns.length
                    ? "Suggestions"
                    : "Answers come up here too"}
              </span>
              <button
                type="button"
                className="btn"
                disabled={at === 0}
                onClick={() => setAt(at - 1)}
              >
                Back
              </button>
              <button
                type="button"
                className="btn"
                disabled={at === turns.length}
                onClick={() => setAt(at + 1)}
              >
                Next
              </button>
            </footer>
          </>
        )}
      </section>
    </>
  );
}

function Suggestion({
  suggestion: { do: what, name, what: about, why },
  on,
  onToggle,
}: {
  suggestion: IdeaSuggestion;
  /** Whether the idea follows it already. */
  on: boolean;
  onToggle: (on: boolean) => void;
}) {
  const add = what === "add";
  return (
    <li>
      <strong>{name}</strong>
      <span>
        {about}
        {why && <span className="muted">{why}</span>}
      </span>
      <button
        type="button"
        className="btn"
        aria-pressed={on}
        aria-label={`${add ? "Add" : "Leave out"} ${name}`}
        title={on ? "Take it back" : undefined}
        onClick={() => onToggle(!on)}
      >
        {add ? (on ? "Added" : "Add") : on ? "Left out" : "Leave out"}
      </button>
    </li>
  );
}
