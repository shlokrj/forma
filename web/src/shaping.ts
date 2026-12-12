import { useCallback, useEffect, useRef, useState } from "react";
import { shapeIdea, type IdeaAnswer, type IdeaForm } from "./api";

/** Giving an idea form: one at a time, stopped by `stop` or by leaving the page. */
export function useShaping() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  /** The form, or null when it was stopped or failed; `error` then says why. */
  const run = useCallback(async (text: string, answers: IdeaAnswer[]): Promise<IdeaForm | null> => {
    if (request.current) return null;
    const mine = new AbortController();
    request.current = mine;
    setBusy(true);
    setError(null);
    try {
      return await shapeIdea(text, answers, mine.signal);
    } catch (err) {
      if (!mine.signal.aborted) setError((err as Error).message);
      return null;
    } finally {
      request.current = null;
      setBusy(false);
    }
  }, []);
  const stop = useCallback(() => request.current?.abort(), []);
  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, stop, clear };
}
