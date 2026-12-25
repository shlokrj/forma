import { useEffect, useState } from "react";
import { ApiError, ideaProgress, type ProgressPayload } from "./api";

/** How often the page asks after the folder while the agent writes. */
export const PROGRESS_MS = 2500;

export interface FolderProgress {
  /** The folder as last read; null until it has been. */
  progress: ProgressPayload | null;
  /** The idea is no longer in the folder (moved, deleted, or unreadable). */
  gone: boolean;
}

/**
 * The live loop (decision 045): follows the folder an idea was started in, asking again every few
 * seconds while the page is in view. Off when there is no folder or Forma isn't on this computer.
 */
export function useFolderProgress(folder: string | undefined, on: boolean): FolderProgress {
  const [state, setState] = useState<FolderProgress>({ progress: null, gone: false });
  useEffect(() => {
    setState({ progress: null, gone: false });
    if (!folder || !on) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const progress = await ideaProgress(folder, stop.signal);
          setState({ progress, gone: false });
        } catch (err) {
          if (stop.signal.aborted) return;
          if (err instanceof ApiError && err.code === "no-idea")
            setState({ progress: null, gone: true });
        }
      }
      if (!stop.signal.aborted) timer = setTimeout(() => void tick(), PROGRESS_MS);
    };
    void tick();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [folder, on]);
  return state;
}
