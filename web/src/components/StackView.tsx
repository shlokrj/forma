import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ENTITY_SWATCH, SWATCHES, swatchFill } from "../kinds";
import { displayName, type ModelIndex } from "../model";
import { projectStack } from "../stack";
import { cx } from "./DocMapView";

interface Props {
  ix: ModelIndex;
  /** Open an entity on the map. */
  onOpen: (id: string) => void;
}

const TILES = 6;

/**
 * The architecture as layers: glass plates in 3D, from what the project does down to why it is
 * built this way. Pick a layer (or scroll over the stack, or use the arrow keys) to lift it: the
 * plates above it peel away and what it uses below is ringed.
 */
export function StackView({ ix, onOpen }: Props) {
  const layers = useMemo(() => projectStack(ix), [ix]);
  const n = layers.length;
  // 0 is the whole stack; 1..n lift one layer.
  const [step, setStep] = useState(0);
  // The plates arrive closed, then fan open.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOpen(true), 650);
    return () => clearTimeout(t);
  }, []);

  const go = useCallback((next: number) => setStep(Math.max(0, Math.min(n, next))), [n]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || document.querySelector("dialog[open]")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft") go(step - 1);
      else if (e.key === "Escape" && step) go(0);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, step]);

  // Scrolling over the stack digs down a layer at a time.
  const lastWheel = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 8) return;
    const now = performance.now();
    if (now - lastWheel.current < 650) return;
    lastWheel.current = now;
    go(step + (e.deltaY > 0 ? 1 : -1));
  };

  if (!n) {
    return (
      <div className="view-empty">
        <h1>No layers yet</h1>
        <p>The docs don't describe features or components for Forma to stack.</p>
      </div>
    );
  }

  const active = step ? layers[step - 1]! : null;
  const reached = new Set(active?.reaches ?? []);
  const gap = Math.min(92, Math.round(380 / Math.max(1, n - 1)));

  return (
    <>
      <section className="layers-panel glass" aria-label="Layers of the architecture">
        <header>
          <h2>{active ? active.title : `${n} layers`}</h2>
          <p>
            {active
              ? active.text
              : "From what the project does down to why it is built this way. Pick a layer, scroll over the stack or use the arrow keys to dig in."}
          </p>
        </header>
        <ol className="layers-list">
          {layers.map((l, i) => (
            <li key={l.id}>
              <button
                type="button"
                className="layers-item"
                aria-current={step === i + 1 ? "step" : undefined}
                onClick={() => go(step === i + 1 ? 0 : i + 1)}
              >
                <span className="layers-num" style={{ background: swatchFill(l.swatch) }}>
                  {i + 1}
                </span>
                <span className="layers-title">{l.title}</span>
                <span className="layers-count">{l.entities.length}</span>
              </button>
            </li>
          ))}
        </ol>
        <footer className="layers-nav">
          <button type="button" className="btn" onClick={() => go(step - 1)} disabled={!step}>
            Up
          </button>
          <span className="layers-where">{step ? `Layer ${step} of ${n}` : "Whole stack"}</span>
          <button
            type="button"
            className="btn btn-ink"
            onClick={() => go(step + 1)}
            disabled={step === n}
          >
            {step ? "Down" : "Dig in"}
          </button>
        </footer>
      </section>

      <div className="layers-stage" onWheel={onWheel}>
        <div
          className={cx("stack-scene", open && "is-open", active && "has-active")}
          style={
            {
              "--gap": `${open ? gap : 14}px`,
              "--spin": `${-38 + step * 2}deg`,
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
                    "--i": i,
                    "--light": SWATCHES[l.swatch][0],
                    "--deep": SWATCHES[l.swatch][1],
                  } as React.CSSProperties
                }
                onClick={() => go(i + 1)}
              >
                <span className="stack-layer-num">{i + 1}</span>
                <div className="stack-tiles">
                  {shown.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className={cx("stack-tile", reached.has(e.id) && "is-reached")}
                      title={`Open ${displayName(e)} on the map`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onOpen(e.id);
                      }}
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
    </>
  );
}
