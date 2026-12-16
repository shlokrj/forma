import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { Mood } from "../amro";
import { reduceMotion } from "../look";
import { cx } from "./DocMapView";

/** Little things Amro does on its own now and then, and how long each takes. */
export const ANTICS = {
  wink: 900,
  look: 2200,
  surprise: 1200,
  sleepy: 3400,
  wiggle: 900,
  spin: 1100,
  shy: 1700,
  bounce: 1000,
} as const;
export type Antic = keyof typeof ANTICS;
const ANTIC_NAMES = Object.keys(ANTICS) as Antic[];

/** One antic every 12 to 30 seconds, never the same twice in a row. */
function useAntics(on: boolean): Antic | null {
  const [antic, setAntic] = useState<Antic | null>(null);
  useEffect(() => {
    if (!on || reduceMotion()) {
      setAntic(null);
      return;
    }
    let last: Antic | null = null;
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(
        () => {
          // Not while the tab is hidden: nobody would see it.
          if (document.hidden) return next();
          const pick = ANTIC_NAMES.filter((a) => a !== last);
          const a = pick[Math.floor(Math.random() * pick.length)]!;
          last = a;
          setAntic(a);
          timer = window.setTimeout(() => {
            setAntic(null);
            next();
          }, ANTICS[a]);
        },
        12_000 + Math.random() * 18_000,
      );
    };
    next();
    return () => {
      clearTimeout(timer);
      setAntic(null);
    };
  }, [on]);
  return antic;
}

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
  // Whimsy only when it has nothing else to show.
  const antic = useAntics(mood === "idle" || mood === "listening");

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
      className={cx("amro", `is-${mood}`, antic && `do-${antic}`, named && "is-named", className)}
      style={{ "--s": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      <span className="amro-aura" />
      {/* Breathing, on its own layer, never stops; what it does (a hop, a tilt, an antic) moves
          the layer inside it, so the two add up instead of one cutting the other off. */}
      <span className="amro-bob">
        <span className="amro-act">
          <span className="amro-body" />
          <span className="amro-face">
            <span className="amro-eyes">
              <span className="amro-eye" />
              <span className="amro-eye" />
            </span>
            <span className="amro-cheek is-l" />
            <span className="amro-cheek is-r" />
            <span className="amro-mouth">
              <span className="amro-o" />
            </span>
          </span>
          <span className="amro-z">z</span>
          {/* Worn only in the festive theme. */}
          <Hat />
        </span>
      </span>
    </span>
  );
}

/**
 * Amro's holiday hat, in its own clay: matte, lit from the top left like its body, no outlines.
 * A soft cone that flops over to one side, a puffy brim that follows its head, and a pom-pom.
 */
function Hat() {
  const id = useId();
  const red = `${id}-red`;
  const snow = `${id}-snow`;
  return (
    <svg className="amro-hat" viewBox="0 0 100 80" aria-hidden="true">
      <defs>
        <radialGradient id={red} cx="30%" cy="20%" r="90%">
          <stop offset="0" stopColor="#ff9a8e" />
          <stop offset="0.45" stopColor="#ef5f5a" />
          <stop offset="1" stopColor="#c23a40" />
        </radialGradient>
        <radialGradient id={snow} cx="32%" cy="25%" r="85%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#f6efe9" />
          <stop offset="1" stopColor="#dfd2c9" />
        </radialGradient>
      </defs>
      <path
        d="M17 62 C 19 38, 34 14, 58 9 C 72 6, 86 12, 92 26 C 93 30, 90 32, 87 30 C 82 25, 76 26, 74 32 C 72 42, 78 52, 84 62 Z"
        fill={`url(#${red})`}
      />
      <path
        d="M13 64 Q 50 52 88 64"
        fill="none"
        stroke={`url(#${snow})`}
        strokeWidth="15"
        strokeLinecap="round"
      />
      <circle cx="90" cy="31" r="9" fill={`url(#${snow})`} />
    </svg>
  );
}
