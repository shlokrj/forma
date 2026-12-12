import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Entity } from "../api";
import { ENTITY_SWATCH, SWATCHES, swatchFill } from "../kinds";
import { connections, displayName, type ModelIndex } from "../model";
import { projectStack } from "../stack";
import { cx } from "./DocMapView";

interface Props {
  ix: ModelIndex;
  /** Open an entity on the map. */
  onOpen: (id: string) => void;
}

/** Tiles a plate holds; past this, the last one says how many more the layer has. */
const TILES = 8;

/** Tiles on the front row of a plate that isn't being read. */
const FRONT = 2;

/** The entrance: how long one plate falls, and how far apart they start. */
const FALL_MS = 900;
const STAGGER_MS = 90;

interface Hover {
  entity: Entity;
  x: number;
  y: number;
}

/**
 * The architecture as layers: glass plates in 3D, from what the project does down to why it is
 * built this way. Pick a layer (or scroll over the stack, or use the arrow keys) to lift it: the
 * plates above it peel away and what it uses below is ringed.
 */
export function StackView({ ix, onOpen }: Props) {
  const layers = useMemo(() => projectStack(ix), [ix]);
  const n = layers.length;
  // The layer being read, by id: the docs may be read further while the stack is open, and layers
  // come in above or below it. Step 0 is the whole stack; 1..n lift one layer.
  const [picked, setPicked] = useState<string | null>(null);
  const step = layers.findIndex((l) => l.id === picked) + 1;
  // The plates wait above their places, then fall one after another, the bottom one first. The
  // stagger is only for the entrance: picking a layer mid-fall ends it and they move from there.
  const [phase, setPhase] = useState<"waiting" | "falling" | "landed">("waiting");
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPhase((p) => (p === "waiting" ? "falling" : p)));
    });
    const t = setTimeout(() => setPhase("landed"), FALL_MS + STAGGER_MS * n);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(t);
    };
  }, [n]);

  const go = useCallback(
    (next: number) => {
      setPhase("landed");
      setPicked(layers[Math.max(0, Math.min(n, next)) - 1]?.id ?? null);
    },
    [layers, n],
  );

  // Pointing at a tile names it in a card by the pointer and rings what it is connected to.
  const [hover, setHover] = useState<Hover | null>(null);
  const linked = useMemo(() => {
    if (!hover) return new Set<string>();
    const ids = [...(ix.out.get(hover.entity.id) ?? []).map((r) => r.target)];
    for (const r of ix.in.get(hover.entity.id) ?? []) ids.push(r.source);
    return new Set(ids);
  }, [hover, ix]);
  useEffect(() => setHover(null), [step]);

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
  // What the layer being read reaches on the other layers (its own parts using each other
  // aren't rung: the whole plate is lit already).
  const own = new Set(active?.entities.map((e) => e.id));
  const reached = new Set((active?.reaches ?? []).filter((id) => !own.has(id)));
  const gap = Math.min(92, Math.round(430 / Math.max(1, n - 1)));

  const tile = (e: Entity) => (
    <button
      key={e.id}
      type="button"
      className={cx(
        "stack-tile",
        reached.has(e.id) && "is-reached",
        linked.has(e.id) && "is-linked",
        hover?.entity.id === e.id && "is-hovered",
      )}
      aria-label={`Open ${displayName(e)} on the map`}
      onClick={(ev) => {
        ev.stopPropagation();
        onOpen(e.id);
      }}
      onPointerEnter={(ev) => setHover({ entity: e, x: ev.clientX, y: ev.clientY })}
      onPointerMove={(ev) => setHover({ entity: e, x: ev.clientX, y: ev.clientY })}
      onPointerLeave={() => setHover(null)}
      onFocus={(ev) => {
        const r = ev.currentTarget.getBoundingClientRect();
        setHover({ entity: e, x: r.right, y: r.top });
      }}
      onBlur={() => setHover(null)}
    >
      <span className="stack-tile-dot" style={{ background: swatchFill(ENTITY_SWATCH[e.type]) }} />
      <span className="stack-tile-name">{displayName(e)}</span>
    </button>
  );

  return (
    <>
      <section className="layers-panel glass" aria-label="Layers of the architecture">
        <header>
          <h2>{active ? active.title : `${n} layers`}</h2>
          <p title={active?.text}>
            {active
              ? active.text
              : "From what the project does down to why it is built this way. Pick a layer, scroll over the stack or use the arrow keys to move through it."}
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
            Back
          </button>
          <span className="layers-where">{step ? `Layer ${step} of ${n}` : "All layers"}</span>
          <button
            type="button"
            className="btn btn-ink"
            onClick={() => go(step + 1)}
            disabled={step === n}
          >
            {step ? "Next" : "Start"}
          </button>
        </footer>
      </section>

      <div className="layers-stage" onWheel={onWheel}>
        <div
          className={cx("stack-scene", phase !== "landed" && `is-${phase}`, active && "has-active")}
          style={
            {
              "--gap": `${gap}px`,
              "--count": n,
              "--fall": `${FALL_MS}ms`,
              "--stagger": `${STAGGER_MS}ms`,
              "--spin": `${-38 + step * 2}deg`,
            } as React.CSSProperties
          }
        >
          {layers.map((l, i) => {
            const shown = l.entities.length > TILES ? l.entities.slice(0, TILES - 1) : l.entities;
            const more = l.entities.length - shown.length;
            // The plate being read shows all its tiles (the top one for the whole stack). The
            // others show a row where the plate above leaves them in view, what it reaches first.
            const lit = active ? active.id === l.id : i === 0;
            const front = [
              ...l.entities.filter((e) => reached.has(e.id)),
              ...l.entities.filter((e) => !reached.has(e.id)),
            ].slice(0, FRONT);
            return (
              <div
                key={l.id}
                className={cx(
                  "stack-layer",
                  lit && "is-lit",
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
                <div className="stack-tiles">
                  {shown.map(tile)}
                  {more > 0 && <span className="stack-tile is-more">and {more} more</span>}
                </div>
                <div className="stack-front">
                  {front.map(tile)}
                  {l.entities.length > FRONT && (
                    <span className="stack-tile is-more">+{l.entities.length - FRONT}</span>
                  )}
                </div>
                <span className="stack-layer-label">
                  <span className="stack-layer-num">{i + 1}</span>
                  {l.title}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {hover && <HoverCard ix={ix} hover={hover} />}
    </>
  );
}

/** What a tile is, by the pointer: its kind, a line about it, and what it connects to. */
function HoverCard({ ix, hover }: { ix: ModelIndex; hover: Hover }) {
  const e = hover.entity;
  const about = e.attrs.summary ?? e.attrs.description;
  const links = connections(ix, e.id).slice(0, 3);
  // Kept on screen: it flips to the left of the pointer near the right edge.
  const flip = hover.x > window.innerWidth - 320;
  return (
    <div
      className="stack-hover"
      role="tooltip"
      style={{
        left: flip ? undefined : hover.x + 16,
        right: flip ? window.innerWidth - hover.x + 16 : undefined,
        top: Math.min(hover.y + 16, window.innerHeight - 180),
      }}
    >
      <span className="stack-hover-kind">
        <span
          className="stack-tile-dot"
          style={{ background: swatchFill(ENTITY_SWATCH[e.type]) }}
        />
        {e.type === "ui-component" ? "interface part" : e.type}
      </span>
      <strong>{displayName(e)}</strong>
      {about && <p>{about}</p>}
      {links.map((g) => (
        <p key={g.verb} className="stack-hover-links">
          <span>{g.verb}</span>{" "}
          {g.items
            .slice(0, 3)
            .map((c) => displayName(c.entity))
            .join(", ")}
          {g.items.length > 3 && ` and ${g.items.length - 3} more`}
        </p>
      ))}
      <span className="stack-hover-hint">Click to open it on the map</span>
    </div>
  );
}
