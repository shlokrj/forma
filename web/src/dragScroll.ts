import { useEffect, useState, type RefObject } from "react";

/** Which ends of a row have more past them, for its fades. */
export interface Ends {
  start: boolean;
  end: boolean;
}

/**
 * A row that runs past its box: drag it with the mouse, turn the wheel over it, and know which
 * ends have more, so the fade shows only there. A drag doesn't count as a click on what it began on.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>): Ends {
  const [ends, setEnds] = useState<Ends>({ start: false, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const start = el.scrollLeft > 1;
      const end = el.scrollLeft < max - 1;
      setEnds((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
    let from: { x: number; left: number; id: number } | null = null;
    let dragged = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      from = { x: e.clientX, left: el.scrollLeft, id: e.pointerId };
      dragged = false;
    };
    const move = (e: PointerEvent) => {
      if (!from) return;
      const dx = e.clientX - from.x;
      if (!dragged && Math.abs(dx) < 4) return;
      if (!dragged) {
        dragged = true;
        el.setPointerCapture(from.id);
        el.classList.add("is-dragging");
      }
      el.scrollLeft = from.left - dx;
    };
    const up = () => {
      from = null;
      el.classList.remove("is-dragging");
    };
    const click = (e: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    // New items change how far it runs without changing its box.
    const changed = new MutationObserver(measure);
    changed.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener("scroll", measure, { passive: true });
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", click, true);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      seen.disconnect();
      changed.disconnect();
      el.removeEventListener("scroll", measure);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("click", click, true);
      el.removeEventListener("wheel", wheel);
    };
  }, [ref]);
  return ends;
}
