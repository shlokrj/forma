import { useEffect, useMemo, useRef } from "react";

/** A press of Enter (or the arrows by the search box): which way to move through the matches. */
export interface SearchStep {
  /** Goes up by one with each press, so the same direction twice still counts. */
  n: number;
  dir: 1 | -1;
}

/** How many things the search found and which of them is showing, counted from 0. */
export interface MatchState {
  total: number;
  current: number | null;
}

/** The next match from `current`, going round at either end, as find in a browser does. */
export function stepMatch(current: number | null, total: number, dir: 1 | -1): number | null {
  if (total === 0) return null;
  if (current === null) return dir > 0 ? 0 : total - 1;
  return (current + dir + total) % total;
}

/**
 * Walks a view's search matches: each step opens the next (or the previous) one and reports
 * "2 of 5" to the search box. A new list of matches starts again before the first.
 */
export function useMatchCursor(
  matches: readonly string[] | null,
  step: SearchStep,
  go: (id: string) => void,
  report: (m: MatchState | null) => void,
): void {
  const key = useMemo(() => (matches ? matches.join("\n") : null), [matches]);
  const cursor = useRef<number | null>(null);
  const latest = useRef({ matches, go, report });
  latest.current = { matches, go, report };

  useEffect(() => {
    cursor.current = null;
    report(latest.current.matches ? { total: latest.current.matches.length, current: null } : null);
  }, [key, report]);

  const firstStep = useRef(step.n);
  useEffect(() => {
    if (step.n === firstStep.current) return;
    const { matches: list, go: open, report: say } = latest.current;
    if (!list?.length) return;
    const next = stepMatch(cursor.current, list.length, step.dir);
    if (next === null) return;
    cursor.current = next;
    open(list[next]!);
    say({ total: list.length, current: next });
  }, [step]);
}
