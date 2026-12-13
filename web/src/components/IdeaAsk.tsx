import { applyEdits, followed, follows, type IdeaEdits } from "../../../src/idea/edits";
import { suggestByRules } from "../../../src/idea/suggest";
import { MAX_QUESTION } from "../../../src/idea/types";
import type { IdeaForm, IdeaSuggestion, IdeaTurn } from "../api";
import { useAgentStatus } from "../agentStatus";
import { useIdeaMood } from "../amro";
import { AmroPage, type PageChat } from "./AmroPage";
import { Busy } from "./Busy";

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
  turns,
  onAsk,
  asking,
  error,
  onStop,
  chats,
  onNewChat,
  onOpenChat,
}: {
  text: string;
  /** As Forma read it, without the edits. */
  form: IdeaForm;
  edits: IdeaEdits;
  onEdits: (edits: IdeaEdits) => void;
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
  const list = (offered: IdeaSuggestion[]) =>
    offered.length > 0 && (
      <ul className="idea-suggestions">
        {offered.map((s) => (
          <Suggestion
            key={`${s.do}-${s.name}`}
            suggestion={s}
            on={follows(now, s)}
            onToggle={(on) => onEdits(followed(read, edits, s, on))}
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
      placeholder="Ask Amro about your idea"
      note={
        error ? (
          <span className="is-error" role="alert" title={error}>
            {error}
          </span>
        ) : noModel ? (
          `${status.error ?? "No model is connected, so there is no one to ask."} The suggestions come from Forma's own rules.`
        ) : (
          "Amro reads your idea, the docs your prompt asks for, and the question."
        )
      }
      starters={STARTERS}
      disabled={noModel}
      busy={!!asking}
      maxLength={MAX_QUESTION}
      intro={{
        title: "Worth adding",
        body: (
          <>
            <p>Things your idea doesn't mention. Add the ones that fit.</p>
            {list(read.suggestions ?? suggestByRules(text, read.features))}
          </>
        ),
      }}
      turns={[
        ...turns.map((t, i) => ({
          key: `${i}-${t.question}`,
          question: t.question,
          body: (
            <>
              <p>{t.answer}</p>
              {list(t.suggestions)}
              <p className="muted">
                Answered by <span title={`${t.by.provider}, ${t.by.model}`}>Amro</span>.
              </p>
            </>
          ),
        })),
        ...(asking
          ? [
              {
                key: `${turns.length}-${asking}`,
                question: asking,
                body: (
                  <Busy
                    title="Thinking it through"
                    note="Reading your idea as it is now."
                    onStop={onStop}
                  />
                ),
              },
            ]
          : []),
      ]}
      onAsk={onAsk}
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
  const add = what === "add";
  const rule = what === "rule";
  return (
    <li>
      <strong>{name}</strong>
      <span>
        {rule && file ? (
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
        aria-label={`${rule ? "Add to the prompt:" : add ? "Add" : "Leave out"} ${name}`}
        title={on ? "Take it back" : undefined}
        onClick={() => onToggle(!on)}
      >
        {rule || add ? (on ? "Added" : "Add") : on ? "Left out" : "Leave out"}
      </button>
    </li>
  );
}
