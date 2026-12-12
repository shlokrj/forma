import { useCallback, useEffect, useRef, useState } from "react";
import { shapeIdea, type IdeaAnswer } from "./api";

/** One request at a time, stopped by `stop` or by leaving the page. */
export function useRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  /** What came back, or null when it was stopped or failed; `error` then says why. */
  const run = useCallback(
    async <T>(send: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
      if (request.current) return null;
      const mine = new AbortController();
      request.current = mine;
      setBusy(true);
      setError(null);
      try {
        return await send(mine.signal);
      } catch (err) {
        if (!mine.signal.aborted) setError((err as Error).message);
        return null;
      } finally {
        request.current = null;
        setBusy(false);
      }
    },
    [],
  );
  const stop = useCallback(() => request.current?.abort(), []);
  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, stop, clear };
}

/** Giving an idea form. */
export function useShaping() {
  const { run, ...rest } = useRequest();
  return {
    ...rest,
    run: useCallback(
      (text: string, answers: IdeaAnswer[]) => run((signal) => shapeIdea(text, answers, signal)),
      [run],
    ),
  };
}
