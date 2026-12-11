import { flushSync } from "react-dom";
import { reduceMotion } from "./components/DocMapView";

/**
 * Applies a state change inside a view transition, so elements that share a
 * `view-transition-name` glide from their old place to their new one. Without
 * the API, or with reduced motion, the change simply happens.
 *
 * A `kind` is set as a class on the page (`vt-<kind>`) while the transition runs,
 * so CSS can give that one transition its own timing.
 */
export function withTransition(change: () => void, kind?: string) {
  if (!document.startViewTransition || reduceMotion()) return change();
  const root = document.documentElement;
  if (kind) root.classList.add(`vt-${kind}`);
  const t = document.startViewTransition(() => flushSync(change));
  if (kind) void t.finished.finally(() => root.classList.remove(`vt-${kind}`));
}
