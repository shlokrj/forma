import { useEffect, useRef, type RefObject } from "react";
import { reduceMotion } from "./components/DocMapView";

export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far `p` is from `from` to `to`, from 0 to 1, easing at both ends. */
export function span(p: number, from: number, to: number): number {
  const t = clamp((p - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** A position among steps that rests on each one, so nothing is left half way for long. */
export function rest(at: number): number {
  const i = Math.floor(at);
  return i + span(at - i, 0.25, 0.75);
}

export interface Frame {
  /** How far the section has been scrolled through, 0 to 1. */
  p: number;
  /** Where the pointer is over the window, -1 to 1 each way. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draws a section from how far the page has been scrolled through it. The position glides after
 * the scroll, so a mouse wheel's steps come out smooth, and nothing runs once it has arrived.
 * A `pinned` section counts from its top reaching the window's top until its end does; one that
 * isn't, from first coming into view until it is all there.
 */
export function useScrollScene(
  ref: RefObject<HTMLElement | null>,
  draw: (f: Frame) => void,
  pinned = true,
) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    const el = ref.current;
    const page = el?.closest<HTMLElement>(".site");
    if (!el || !page) return;
    const still = reduceMotion();
    const now = { p: -1, x: 0, y: 0 };
    const pointer = { x: 0, y: 0 };
    let raf = 0;
    let before = 0;

    const frame = (time: number) => {
      raf = 0;
      const box = el.getBoundingClientRect();
      const height = page.clientHeight;
      const top = box.top - page.getBoundingClientRect().top;
      const p = pinned
        ? clamp(-top / Math.max(1, box.height - height))
        : clamp((height - top) / Math.max(1, box.height));
      const near = top < height * 1.2 && top + box.height > -height * 0.2;
      const k = still || now.p < 0 || !near ? 1 : 1 - Math.exp(-Math.min(50, time - before) / 95);
      before = time;
      now.p = now.p < 0 ? p : mix(now.p, p, k);
      now.x = mix(now.x, pointer.x, k);
      now.y = mix(now.y, pointer.y, k);
      const left = Math.abs(now.p - p) + Math.abs(now.x - pointer.x) + Math.abs(now.y - pointer.y);
      if (left < 0.0006) now.p = p;
      latest.current({ ...now, width: page.clientWidth, height });
      if (left >= 0.0006) raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (raf) return;
      before = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const move = (e: PointerEvent) => {
      if (still || e.pointerType !== "mouse") return;
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      const top = el.getBoundingClientRect();
      if (top.bottom > 0 && top.top < window.innerHeight) wake();
    };
    // Drawn once before it is first seen, so nothing starts out of place.
    frame(performance.now());
    page.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("pointermove", move, { passive: true });
    const ro = new ResizeObserver(wake);
    ro.observe(page);
    return () => {
      cancelAnimationFrame(raf);
      page.removeEventListener("scroll", wake);
      window.removeEventListener("pointermove", move);
      ro.disconnect();
    };
  }, [ref, pinned]);
}
