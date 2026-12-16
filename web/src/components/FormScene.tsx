import { useEffect, useRef, type ReactNode } from "react";
import { swatchFill } from "../kinds";
import { useNarrow } from "../narrow";
import { mix, span, useScrollScene, type Frame } from "../scroll";
import { connect, fitMap, NODE, SHEET_H, SHEETS } from "../sheets";
import { reduceMotion } from "../look";

/**
 * The home page's opening: pages of Markdown float around what is passed in, and as the page is
 * scrolled they come together, fold down to their headings and join up into a map.
 */
export function FormScene({ children }: { children: ReactNode }) {
  const scene = useRef<HTMLElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const sheets = useRef<(HTMLDivElement | null)[]>([]);
  const arrows = useRef<(SVGPathElement | null)[]>([]);
  const joins = useRef<SVGGElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const dusk = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const at = narrow ? "phone" : "map";
  const size = NODE[at];
  const links = SHEETS.flatMap((s) =>
    s.uses.map((u) => ({ from: s, to: SHEETS.find((o) => o.name === u)! })),
  );

  // The pages are dealt out from the middle when the page opens.
  const dealt = useRef(reduceMotion() ? 1 : 0);
  const last = useRef<Frame | null>(null);

  const draw = (f: Frame) => {
    last.current = f;
    const still = reduceMotion();
    // Without motion they are either pages or a map, with a fade between.
    const p = still ? (f.p < 0.5 ? 0 : 1) : f.p;
    const fit = fitMap(f.width, f.height, narrow);
    if (plane.current) {
      const lie = span(p, 0.25, 0.5) - span(p, 0.56, 0.78);
      const loose = 1 - span(p, 0.22, 0.62);
      plane.current.style.transform = `translateY(${(1 - loose) * fit.down}px) rotateX(${
        lie * 32 - f.y * 2.5 * (loose + 0.6)
      }deg) rotateY(${f.x * 3.5 * (loose + 0.6)}deg) rotateZ(${lie * -9}deg)`;
      plane.current.style.opacity = still ? String(Math.min(1, Math.abs(f.p - 0.5) / 0.1)) : "1";
    }
    const landed = fit.scale;
    joins.current?.setAttribute("transform", `scale(${landed})`);
    const loose = narrow ? 0.72 : Math.max(0.72, Math.min(1.25, f.width / 1240));
    SHEETS.forEach((s, i) => {
      const el = sheets.current[i];
      if (!el) return;
      const t = span(p, 0.2 + i * 0.014, 0.56 + i * 0.014);
      const fold = span(p, 0.42 + i * 0.012, 0.62 + i * 0.012);
      const out = dealt.current;
      // On a phone the words need the whole width, so the pages wait under them.
      const x0 = s.from.x * f.width * (narrow ? 0.9 : 1) * out;
      const y0 = (narrow ? 0.62 + s.from.y * 0.35 : s.from.y) * f.height * out;
      const h = mix(SHEET_H, size.h, fold);
      const depth = (s.from.z + 220) / 320;
      const x = mix(x0 + f.x * -26 * depth, s[at][0] * landed, t);
      const y = mix(y0 + f.y * -18 * depth, s[at][1] * landed, t);
      // They swing up through the air on the way, each a little after the one before.
      const lift = Math.sin(t * Math.PI) * (40 + i * 10);
      el.style.height = `${h}px`;
      el.style.width = `${size.w}px`;
      el.style.transform = `translate3d(${x - size.w / 2}px, ${y - h / 2}px, ${
        mix(s.from.z, 0, t) + lift
      }px) rotateY(${mix(narrow ? 0 : s.from.tip, 0, t)}deg) rotateZ(${mix(s.from.turn * out, 0, t)}deg) scale(${mix(
        loose * mix(0.7, 1, out),
        landed,
        t,
      )})`;
      el.style.opacity = String(Math.min(1, out * 1.6));
      el.style.filter = s.from.z < -100 && t < 1 ? `blur(${((1 - t) * 2.4).toFixed(2)}px)` : "";
      el.style.setProperty("--fold", String(fold));
      el.style.setProperty("--loose", String(1 - t));
    });
    arrows.current.forEach((a, i) => {
      if (!a) return;
      const t = span(p, 0.66 + i * 0.018, 0.78 + i * 0.018);
      // One not begun would still leave a speck where it starts.
      a.style.visibility = t > 0 ? "visible" : "hidden";
      a.style.strokeDashoffset = String(1 - t);
      a.style.markerEnd = t > 0.96 ? "url(#form-arrow)" : "none";
    });
    if (hero.current) {
      const gone = span(f.p, 0.16, 0.42);
      hero.current.style.opacity = String(1 - gone);
      // Still there to be scrolled back to, but not to be tabbed into unseen.
      hero.current.style.visibility = gone === 1 ? "hidden" : "";
    }
    if (words.current) {
      const t = span(f.p, 0.56, 0.72);
      words.current.style.opacity = String(t);
      words.current.style.transform = still ? "" : `translateY(${(1 - t) * 40}px)`;
    }
    if (dusk.current) dusk.current.style.opacity = String(span(f.p, 0.15, 0.7));
  };
  useScrollScene(scene, draw);

  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    if (dealt.current === 1) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 1300);
      dealt.current = 1 - (1 - t) ** 4;
      if (last.current) latest.current(last.current);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <section className="form-scene" ref={scene}>
      <div className="form-stage">
        <div className="form-dusk" ref={dusk} aria-hidden="true" />
        <Lights />
        <div className="form-space" aria-hidden="true">
          <div className="form-plane" ref={plane}>
            <svg className="form-arrows" viewBox="-600 -400 1200 800" width="1200" height="800">
              <defs>
                <marker
                  id="form-arrow"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                >
                  <path d="M0,0.5 L7.5,4 L0,7.5 z" className="arrow-tip" />
                </marker>
              </defs>
              <g ref={joins}>
                {links.map(({ from, to }, i) => (
                  <path
                    key={`${from.name}>${to.name}`}
                    ref={(el) => {
                      arrows.current[i] = el;
                    }}
                    d={connect(from[at], to[at], size)}
                    pathLength={1}
                  />
                ))}
              </g>
            </svg>
            {SHEETS.map((s, i) => (
              <div
                key={s.name}
                className="form-sheet"
                ref={(el) => {
                  sheets.current[i] = el;
                }}
                style={{ "--i": i } as React.CSSProperties}
              >
                <div className="form-sheet-page">
                  <p className="form-sheet-top">
                    <span style={{ background: swatchFill(s.swatch) }} />
                    <span className="form-sheet-file">{s.file}</span>
                    <span className="form-sheet-kind">{s.kind}</span>
                  </p>
                  <p className="form-sheet-name">
                    <span>##</span>
                    <b>{s.name}</b>
                  </p>
                  <p className="form-sheet-body">
                    {s.lines.map((l, j) => (
                      <span key={j}>{l}</span>
                    ))}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="form-words" ref={words}>
          <h2>Every heading becomes a part you can see</h2>
          <p>Forma reads the Markdown and draws what uses what.</p>
        </div>
      </div>
      <div className="form-hero" ref={hero}>
        {children}
      </div>
    </section>
  );
}

/** How many bulbs hang on the festive theme's string of lights, and how many hang between hooks. */
const BULBS = 25;
const SPAN = 5;
/** Each bulb along the string: across in %, down in px, sagging between hooks. */
const BULB_AT = Array.from({ length: BULBS }, (_, i) => ({
  x: ((i + 0.5) / BULBS) * 100,
  // On the wire: the curve from one hook to the next is 8 + 80·f·(1 − f).
  y: 8 + 80 * (((i + 0.5) % SPAN) / SPAN) * (1 - ((i + 0.5) % SPAN) / SPAN),
}));
/** The wire through them, hook to hook. */
const WIRE = (() => {
  const hooks = Math.ceil(BULBS / SPAN);
  const step = (SPAN / BULBS) * 100;
  let d = "M0 8";
  for (let h = 0; h < hooks; h++) {
    const a = h * step;
    d += ` Q ${(a + step / 2).toFixed(2)} 48 ${(a + step).toFixed(2)} 8`;
  }
  return d;
})();

/**
 * A string of lights across the top of the front page, shown only in the festive theme (decision
 * 041): bulbs in cranberry, pine, ice and warm white that twinkle out of step.
 */
function Lights() {
  return (
    <div className="form-lights" aria-hidden="true">
      <svg viewBox="0 0 100 48" preserveAspectRatio="none">
        <path d={WIRE} vectorEffect="non-scaling-stroke" />
      </svg>
      {BULB_AT.map((b, i) => (
        <i key={i} style={{ left: `${b.x}%`, top: `${b.y}px`, "--n": i } as React.CSSProperties} />
      ))}
    </div>
  );
}
