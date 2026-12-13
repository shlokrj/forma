import type { MouseEvent } from "react";

/**
 * Double-clicking a thing opens or changes it, everywhere in Forma. Always a faster way to what a
 * button does too, since a phone has no double click. `title` says so on hover.
 */
export const onTwice = (act: () => void, title: string) => ({
  title,
  onDoubleClick: (e: MouseEvent) => {
    if ((e.target as Element).closest("button, a, input, textarea")) return;
    // The browser selects the word under it; nobody asked for that.
    getSelection()?.removeAllRanges();
    act();
  },
});
