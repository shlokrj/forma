import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Lets what is inside it leave as it came. When its child goes away it is kept, marked
 * `data-leaving`, until the CSS transitions that mark sets off have run. Going back on it
 * halfway turns them around. With reduced motion nothing runs, so it goes at once.
 *
 * What is there from the start doesn't slide in (the view itself is arriving), and swapping one
 * child for another doesn't either: both count as entered already.
 */
export function Presence({ children }: { children: ReactNode }) {
  const here = Boolean(children);
  const last = useRef<ReactNode>(null);
  if (here) last.current = children;
  const [gone, setGone] = useState(!here);
  if (here && gone) setGone(false);
  const fromStart = useRef(here);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (here) {
      // Settle the starting style first, or there would be nothing to move from.
      for (const c of el.children) void getComputedStyle(c).opacity;
      el.dataset.entered = "";
      return;
    }
    let cancelled = false;
    const leave = () => {
      if (cancelled) return;
      fromStart.current = false;
      last.current = null;
      setGone(true);
    };
    const moving = [...el.children]
      .flatMap((c) => c.getAnimations())
      .filter((a) => a instanceof CSSTransition);
    if (moving.length) void Promise.allSettled(moving.map((a) => a.finished)).then(leave);
    else leave();
    return () => {
      cancelled = true;
    };
  }, [here]);

  if (!here && gone) return null;
  return (
    <div
      ref={box}
      className="presence"
      data-entered={fromStart.current ? "" : undefined}
      data-leaving={here ? undefined : ""}
      inert={!here}
    >
      {here ? children : last.current}
    </div>
  );
}

/** True while open and for a moment after, so a dialog's contents fade out with it. */
export function useLinger(open: boolean, ms = 260): boolean {
  const [lingering, setLingering] = useState(open);
  if (open && !lingering) setLingering(true);
  useEffect(() => {
    if (open) return;
    const t = setTimeout(() => setLingering(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return open || lingering;
}

/** True for a moment after `value` changes, so cards can glide to new places, and only then. */
export function useSettling(value: unknown, ms = 480): boolean {
  const [seen, setSeen] = useState({ value, moving: false });
  if (seen.value !== value) setSeen({ value, moving: true });
  const { moving } = seen;
  useEffect(() => {
    if (!moving) return;
    const t = setTimeout(() => setSeen((s) => ({ ...s, moving: false })), ms);
    return () => clearTimeout(t);
  }, [moving, value, ms]);
  return moving;
}
