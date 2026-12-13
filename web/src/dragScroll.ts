import { useEffect, type RefObject } from "react";

/**
 * A row that runs past its box: drag it with the mouse, turn the wheel over it, and mark which
 * ends have more (`has-before`, `has-after`), so the fade shows only there. A drag doesn't count
 * as a click on what it began on. The classes are set on the row itself, not through React, so a
 * render during a drag can't take them away.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      el.classList.toggle("has-before", el.scrollLeft > 1);
      el.classList.toggle("has-after", el.scrollLeft < max - 1);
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
        try {
          el.setPointerCapture(from.id);
        } catch {
          // A pointer the browser no longer knows: the drag goes on without holding it.
        }
        el.classList.add("is-dragging");
      }
      el.scrollLeft = from.left - dx;
    };
    const up = (e: PointerEvent) => {
      if (from && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      from = null;
      el.classList.remove("is-dragging");
    };
    const click = (e: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    };
    // A wheel turned over the row moves it sideways; a trackpad's own sideways swipe is left be.
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      const step = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1;
      el.scrollLeft += e.deltaY * step;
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
}
