import { useEffect, useMemo, useRef, useState } from "react";
import { ENTITY_SWATCH, SWATCHES, swatchFill } from "../kinds";
import { displayName, type ModelIndex } from "../model";
import { projectStack } from "../stack";
import { cx } from "./DocMapView";

interface Props {
  ix: ModelIndex;
  name: string;
  onOpen: (id: string) => void;
  onTour: () => void;
}

const TILES = 6;

/**
 * "Dig into the stack": the project's layers as glass plates in 3D. Scrolling the captions on the
 * left lifts one plate at a time and lights what it reaches in the plates below.
 */
export function StackStory({ ix, name, onOpen, onTour }: Props) {
  const layers = useMemo(() => projectStack(ix), [ix]);
  // Step 0 is the closed stack, then one step per layer, then the whole stack open.
  const [step, setStep] = useState(0);
  const steps = useRef<(HTMLElement | null)[]>([]);

  // The step whose caption crosses the middle of the window is the one shown.
  useEffect(() => {
    let frame = 0;
    const pick = () => {
      frame = 0;
      // On small screens the scene is pinned at the top, so read from lower down.
      const mid = window.innerHeight * (window.innerWidth <= 900 ? 0.72 : 0.5);
      let best = -1;
      let bestDist = Infinity;
      steps.current.forEach((el, i) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        const d =
          r.top <= mid && r.bottom >= mid
            ? 0
            : Math.min(Math.abs(r.top - mid), Math.abs(r.bottom - mid));
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      if (best >= 0) setStep(best);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(pick);
    };
    pick();
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onScroll);
    };
  }, [layers.length]);

  if (layers.length < 2) return null;

  const active = step >= 1 && step <= layers.length ? layers[step - 1]! : null;
  const reached = new Set(active?.reaches ?? []);
  const open = step > 0;
  const n = layers.length;
  // Keep the open stack inside the stage, however many layers there are.
  const gap = Math.min(96, Math.round(360 / (n - 1)));

  return (
    <section className="stack" aria-labelledby="stack-title">
      <div className="stack-copy">
        <div
          className="stack-step stack-intro"
          data-step={0}
          ref={(el) => {
            steps.current[0] = el;
          }}
        >
          <h2 id="stack-title">Dig into the stack</h2>
          <p>
            {name} in {n} layers, from what it does for people down to why it is built this way.
            Scroll to lift them one at a time.
          </p>
        </div>
        {layers.map((l, i) => (
          <div
            key={l.id}
            className={cx("stack-step", step === i + 1 && "is-current")}
            data-step={i + 1}
            ref={(el) => {
              steps.current[i + 1] = el;
            }}
          >
            <p className="stack-count">
              Layer {i + 1} of {n}
            </p>
            <h3>
              <span className="stack-dot" style={{ background: swatchFill(l.swatch) }} />
              {l.title}
            </h3>
            <p>{l.text}</p>
          </div>
        ))}
        <div
          className={cx("stack-step", step === n + 1 && "is-current")}
          data-step={n + 1}
          ref={(el) => {
            steps.current[n + 1] = el;
          }}
        >
          <h3>That's the whole stack</h3>
          <p>
            Each layer leans on the one below it. The tour walks the same path on the full map, one
            part at a time, with the lines from the docs that say so.
          </p>
          <button type="button" className="btn btn-ink btn-lg" onClick={onTour}>
            Take the tour
          </button>
        </div>
      </div>

      <div className="stack-stage" aria-hidden="true">
        <div
          className={cx("stack-scene", open && "is-open", active && "has-active")}
          style={
            {
              "--gap": `${open ? gap : 14}px`,
              "--spin": `${-38 + Math.min(step, n + 1) * 2}deg`,
            } as React.CSSProperties
          }
        >
          {layers.map((l, i) => {
            const shown = l.entities.length > TILES ? l.entities.slice(0, TILES - 1) : l.entities;
            const more = l.entities.length - shown.length;
            return (
              <div
                key={l.id}
                className={cx(
                  "stack-layer",
                  active?.id === l.id && "is-active",
                  active && i < step - 1 && "is-above",
                )}
                style={
                  {
                    "--z": n - 1 - i,
                    "--light": SWATCHES[l.swatch][0],
                    "--deep": SWATCHES[l.swatch][1],
                  } as React.CSSProperties
                }
              >
                <span className="stack-layer-num">{i + 1}</span>
                <div className="stack-tiles">
                  {shown.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      tabIndex={-1}
                      className={cx("stack-tile", reached.has(e.id) && "is-reached")}
                      onClick={() => onOpen(e.id)}
                    >
                      <span
                        className="stack-tile-dot"
                        style={{ background: swatchFill(ENTITY_SWATCH[e.type]) }}
                      />
                      <span className="stack-tile-name">{displayName(e)}</span>
                    </button>
                  ))}
                  {more > 0 && <span className="stack-tile is-more">and {more} more</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
