import { useEffect, useLayoutEffect, useState } from "react";
import { Swap } from "./Swap";

export type CopyState = "ready" | "copied" | "failed";

/** Copies text, says so for a moment, and starts over when the text changes. */
export function useCopy(text: string | null): [CopyState, () => void] {
  const [state, setState] = useState<CopyState>("ready");
  useLayoutEffect(() => setState("ready"), [text]);
  useEffect(() => {
    if (state === "ready") return;
    const t = setTimeout(() => setState("ready"), 2400);
    return () => clearTimeout(t);
  }, [state]);
  const copy = () =>
    void ((text && navigator.clipboard?.writeText(text)) || Promise.reject(new Error())).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  return [state, copy];
}

/**
 * A copy button's words, the same everywhere: its own, then "Copied" or "Can't copy", each in the
 * same spot, so the button keeps the width of the longest and the change fades in.
 */
export function CopyLabel({ label, state }: { label: string; state: CopyState }) {
  return (
    <span aria-live="polite">
      <Swap
        options={[label, "Copied", "Can't copy"]}
        shown={state === "copied" ? 1 : state === "failed" ? 2 : 0}
      />
    </span>
  );
}
