import { useEffect, useRef, type CSSProperties } from "react";
import type { Mood } from "../amro";
import { reduceMotion } from "../look";
import { cx } from "./DocMapView";

/**
 * Amro: a soft apricot blob of clay that hasn't settled on a shape, like a project before Forma
 * reads it. It breathes, blinks and looks where the pointer is; it swirls while it thinks and
 * beams when it has answered. With less motion it holds still and only its face changes.
 */
export function AmroBlob({
  size,
  mood = "idle",
  named = false,
  className,
}: {
  size: number;
  mood?: Mood;
  /** Carries the view transition's name, so it flies from the corner to the Ask page. */
  named?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  // Its eyes follow the pointer, a little: never far enough to leave its face.
  useEffect(() => {
    const el = ref.current;
    if (!el || reduceMotion()) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const look = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / 320) * size * 0.08;
      el.style.setProperty("--lx", `${((dx / d) * reach).toFixed(1)}px`);
      el.style.setProperty("--ly", `${((dy / d) * reach).toFixed(1)}px`);
    };
    const onMove = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!frame) frame = requestAnimationFrame(look);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [size]);

  return (
    <span
      ref={ref}
      className={cx("amro", `is-${mood}`, named && "is-named", className)}
      style={{ "--s": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      <span className="amro-aura" />
      <span className="amro-bob">
        <span className="amro-body">
          <span className="amro-sheen" />
        </span>
        <span className="amro-face">
          <span className="amro-eye" />
          <span className="amro-eye" />
          <span className="amro-cheek" />
          <span className="amro-cheek" />
          <span className="amro-mouth" />
        </span>
      </span>
    </span>
  );
}
