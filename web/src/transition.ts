import { flushSync } from "react-dom";
import { reduceMotion } from "./components/DocMapView";

/**
 * Applies a state change inside a view transition, so elements that share a
 * `view-transition-name` glide from their old place to their new one. Without
 * the API, or with reduced motion, the change simply happens.
 */
export function withTransition(change: () => void) {
  if (document.startViewTransition && !reduceMotion())
    document.startViewTransition(() => flushSync(change));
  else change();
}
