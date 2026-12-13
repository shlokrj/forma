import { useIdeaMood } from "../amro";
import { useAgentStatus } from "../agentStatus";
import type { IdeaTurn } from "../api";
import type { IdeaTab } from "../route";
import { AmroDock, type DockTurn } from "./Amro";

const LOOKING: Record<IdeaTab, string> = {
  overview: "your idea",
  questions: "the questions about your idea",
  files: "the files your idea needs",
  ask: "your idea",
  prompt: "the prompt for your agent",
};

const SUGGEST: Record<IdeaTab, string[]> = {
  overview: ["What am I missing?", "Is there a simpler way?", "What can wait until later?"],
  questions: ["Which of these questions matter most?", "What would you answer here?"],
  files: ["Which files matter most?", "Is any file not worth writing yet?"],
  ask: [],
  prompt: ["Is the prompt missing anything?", "What will my agent find hardest?"],
};

/**
 * Amro on an idea's page (decision 030): the same blob in the corner, asking about the idea as it
 * stands. The answers are the Ask tab's, which is where its suggestions are taken up.
 */
export function IdeaAmro({
  tab,
  turns,
  asking,
  busy,
  error,
  onAsk,
  onTab,
}: {
  tab: IdeaTab;
  turns: IdeaTurn[];
  /** The question being answered. */
  asking: string | null;
  busy: boolean;
  error: string | null;
  onAsk: (question: string) => void;
  onTab: (tab: IdeaTab) => void;
}) {
  const status = useAgentStatus();
  const noModel = status !== null && !status.ready;
  const mood = useIdeaMood(busy, error, turns.length);
  if (tab === "ask") return null;

  const shown: DockTurn[] = turns.slice(-6).map((t, i) => ({
    key: `${turns.length - 6 + i}-${t.question}`,
    question: t.question,
    copy: t.answer,
    answer: (
      <div className="agent">
        <div className="agent-text">
          <p>{t.answer}</p>
        </div>
        {t.suggestions.length > 0 && (
          <button type="button" className="link-btn amro-more" onClick={() => onTab("ask")}>
            {t.suggestions.length === 1
              ? "1 suggestion to add, on Amro's page"
              : `${t.suggestions.length} suggestions to add, on Amro's page`}
          </button>
        )}
      </div>
    ),
  }));
  if (busy && asking) {
    shown.push({
      key: `asking-${asking}`,
      question: asking,
      answer: (
        <div className="agent is-running">
          <ol className="agent-steps">
            <li className="is-now agent-thinking">Reading your idea as it is now</li>
          </ol>
        </div>
      ),
    });
  }

  return (
    <AmroDock
      mood={mood}
      seeing={<>Looking at {LOOKING[tab]}</>}
      hint={{ text: "Ask Amro about your idea" }}
      suggestions={SUGGEST[tab]}
      turns={shown}
      busy={busy}
      disabled={noModel}
      note={
        noModel
          ? `${status.error ?? "No model is connected."} Amro needs one to answer about an idea.`
          : error
      }
      onAsk={onAsk}
      onPage={() => onTab("ask")}
      hello="I'm Amro. Ask me about your idea, and I'll suggest what to add or leave out."
    />
  );
}
