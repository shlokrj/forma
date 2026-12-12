import { useEffect, useState } from "react";

const PHONE = "(max-width: 760px)";

/** Whether a media query holds, following it as the window is resized. */
export function useMedia(query: string): boolean {
  const [holds, setHolds] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setHolds(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return holds;
}

/** Whether the window is phone-narrow. */
export const useNarrow = () => useMedia(PHONE);
