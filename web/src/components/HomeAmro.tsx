import { useState } from "react";
import { useBeaming } from "../amro";
import { homeAnswer, HOME_SUGGESTIONS, type HomeAnswer } from "../homeAmro";
import { AmroDock } from "./Amro";

interface Turn {
  id: number;
  question: string;
  answer: HomeAnswer;
}

/**
 * Amro on the front page (decision 032): the same blob in the corner, answering about Forma
 * itself. What is already an idea or a repo link it offers to put in the box.
 */
export function HomeAmro({ onPut }: { onPut: (door: "idea" | "project", value: string) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const last = turns.at(-1);
  const beaming = useBeaming(last ? last.id : null);
  return (
    <AmroDock
      mood={beaming ? "happy" : "idle"}
      seeing={<>Looking at the front page</>}
      hint={{ text: "Ask Amro about Forma" }}
      suggestions={HOME_SUGGESTIONS.filter((q) => !turns.some((t) => t.question === q))}
      busy={false}
      turns={turns.map((t) => ({
        key: t.id,
        question: t.question,
        ...(!t.answer.put && { copy: t.answer.text }),
        answer: (
          <div className="agent">
            <div className="agent-text">
              <p>{t.answer.text}</p>
            </div>
            {t.answer.put && (
              <button
                type="button"
                className="link-btn amro-more"
                onClick={() => onPut(t.answer.put!.door, t.answer.put!.value)}
              >
                {t.answer.put.door === "idea"
                  ? "Put it in the idea box"
                  : "Put it in the project box"}
              </button>
            )}
          </div>
        ),
      }))}
      onAsk={(question) =>
        setTurns((all) => [
          ...all.slice(-11),
          { id: (all.at(-1)?.id ?? 0) + 1, question, answer: homeAnswer(question) },
        ])
      }
      onClear={() => setTurns([])}
      hello="I'm Amro. Ask me how Forma works. Or write your idea, or paste a GitHub link, and I'll put it in the right box."
    />
  );
}
