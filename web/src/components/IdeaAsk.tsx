import { applyEdits, followed, follows, type IdeaEdits } from "../../../src/idea/edits";
import { suggestByRules } from "../../../src/idea/suggest";
import { MAX_QUESTION } from "../../../src/idea/types";
import type { IdeaAnswer, IdeaForm, IdeaSuggestion, IdeaTurn } from "../api";
import { useAgentStatus } from "../agentStatus";
import { useIdeaMood } from "../amro";
import { useState } from "react";
import { AmroPage, type PageChat } from "./AmroPage";
import { IdeaTalk } from "./IdeaTalk";

/** Worth asking of any idea. */
const STARTERS = [
  "What am I missing?",
  "What can wait until later?",
  "Is there a simpler way?",
  "What would make it stand out?",
];

/**
 * Suggestions for an idea, and Amro to ask for more, on the same page as a project's (AmroPage).
 * A suggestion that is taken up becomes one of the user's own edits, and the prompt has it at once.
 */
export function IdeaAsk({
  text,
  form: read,
  edits,
  onEdits,
  answers,
  onAnswer,
  turns,
  onAsk,
  asking,
  error,
  onStop,
  chats,
  onNewChat,
  onOpenChat,
  open,
  changed,
  shaping,
  onShape,
}: {
  /** The questions still open, to talk through. */
  open: { ask: string; why: string; options: string[] }[];
  /** The form was made before the answers given since. */
  changed: boolean;
  shaping: boolean;
  onShape: () => void;
  text: string;
  /** As Forma read it, without the edits. */
  form: IdeaForm;
  edits: IdeaEdits;
  onEdits: (edits: IdeaEdits) => void;
  /** What they settled of the open questions. */
  answers: IdeaAnswer[];
  /** Settle a question, or unsettle it with "". */
  onAnswer: (ask: string, answer: string) => void;
  /** What was asked in this chat, oldest first. */
  turns: IdeaTurn[];
  onAsk: (question: string) => void;
  /** The question being answered. */
  asking: string | null;
  error: string | null;
  onStop: () => void;
  chats: PageChat[];
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
}) {
  const status = useAgentStatus();
  const noModel = status !== null && !status.ready;
  const mood = useIdeaMood(!!asking, error, turns.length);
  const now = applyEdits(read, edits);
  // A talk starts with what is open then, and that list holds still as it is answered.
  const [talk, setTalk] = useState<typeof open | null>(() => (open.length ? open : null));
  const list = (offered: IdeaSuggestion[]) =>
    offered.length > 0 && (
      <ul className="idea-suggestions">
        {offered.map((s) => (
          <Suggestion
            key={`${s.do}-${s.name}`}
            suggestion={s}
            on={
              s.do === "answer"
                ? answers.some((a) => a.ask === s.name && a.answer.trim() === s.what)
                : follows(now, s)
            }
            onToggle={(on) =>
              s.do === "answer"
                ? onAnswer(s.name, on ? s.what : "")
                : onEdits(followed(read, edits, s, on))
            }
          />
        ))}
      </ul>
    );

  return (
    <AmroPage
      title="Ask Amro about your idea"
      lines={[
        "Add what fits, and the prompt has it at once.",
        "Ask about anything you're unsure of.",
      ]}
      mood={mood}
      placeholder="Ask Amro anything"
      note={
        error ? (
          <span className="is-error" role="alert" title={error}>
            {error}
          </span>
        ) : noModel ? (
          `${status.error ?? "No model is connected."} Forma can still write down how your agent should work, like "never push"; anything else needs a model.`
        ) : (
          "Amro reads your idea, the docs your prompt asks for, and the question."
        )
      }
      starters={STARTERS}
      busy={!!asking}
      maxLength={MAX_QUESTION}
      intro={
        talk
          ? {
              title: "Let's talk it through",
              body: (
                <IdeaTalk
                  questions={talk}
                  answers={answers}
                  onAnswer={onAnswer}
                  changed={changed}
                  shaping={shaping}
                  onShape={onShape}
                  onDone={() => setTalk(null)}
                />
              ),
            }
          : {
              title: "Worth adding",
              body: (
                <>
                  <p>
                    Things your idea doesn't mention. Add the ones that fit.
                    {open.length > 0 && (
                      <>
                        {" "}
                        {open.length} {open.length === 1 ? "question is" : "questions are"} still
                        open.{" "}
                        <button type="button" className="link-btn" onClick={() => setTalk(open)}>
                          Talk {open.length === 1 ? "it" : "them"} through
                        </button>
                      </>
                    )}
                  </p>
                  {list(read.suggestions ?? suggestByRules(text, read.features))}
                </>
              ),
            }
      }
      turns={[
        ...turns.map((t, i) => ({
          key: `${i}-${t.question}`,
          question: t.question,
          body: (
            <>
              <p>{t.answer}</p>
              {list(t.suggestions)}
              <p className="muted">
                {t.by.provider === "Forma" ? (
                  "Answered from Forma's own rules, without a model."
                ) : (
                  <>
                    Answered by <span title={`${t.by.provider}, ${t.by.model}`}>Amro</span>.
                  </>
                )}
              </p>
            </>
          ),
        })),
        ...(asking
          ? [
              {
                key: `${turns.length}-${asking}`,
                question: asking,
                // The same as a project's answer while it is written: what Amro is doing now.
                body: (
                  <article className="agent is-running" aria-busy="true">
                    <ol className="agent-steps" aria-label="What it is doing">
                      <li className="is-now agent-thinking">Reading your idea as it is now</li>
                    </ol>
                  </article>
                ),
              },
            ]
          : []),
      ]}
      onAsk={onAsk}
      onStop={onStop}
      chats={chats}
      onNewChat={onNewChat}
      onOpenChat={onOpenChat}
    />
  );
}

function Suggestion({
  suggestion: { do: what, name, what: about, why, file },
  on,
  onToggle,
}: {
  suggestion: IdeaSuggestion;
  /** Whether the idea follows it already. */
  on: boolean;
  onToggle: (on: boolean) => void;
}) {
  const kept = what === "add" || what === "rule";
  const used = what === "answer" || what === "name";
  const label = kept
    ? on
      ? "Added"
      : "Add"
    : used
      ? on
        ? "Used"
        : "Use"
      : on
        ? "Left out"
        : "Leave out";
  return (
    <li>
      <strong>{name}</strong>
      <span>
        {what === "rule" && file ? (
          <>
            In <code>{file}</code>: {about}
          </>
        ) : (
          about
        )}
        {why && <span className="muted">{why}</span>}
      </span>
      <button
        type="button"
        className="btn"
        aria-pressed={on}
        aria-label={`${
          what === "rule"
            ? "Add to the prompt:"
            : what === "answer"
              ? `Answer "${name}" with`
              : what === "name"
                ? "Call it"
                : what === "add"
                  ? "Add"
                  : "Leave out"
        } ${what === "answer" || what === "name" ? about : name}`}
        title={on ? "Take it back" : undefined}
        onClick={() => onToggle(!on)}
      >
        {label}
      </button>
    </li>
  );
}
