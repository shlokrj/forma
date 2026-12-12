import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entity } from "../api";
import { ENTITY_SWATCH, SWATCHES, swatchFill } from "../kinds";
import { connections, displayName, type ModelIndex } from "../model";
import { projectStack } from "../stack";
import { PLATE, stackLayout, TILT, TURN } from "../stackLayout";
import { cx } from "./DocMapView";

interface Props {
  ix: ModelIndex;
  /** Open an entity on the map. */
  onOpen: (id: string) => void;
}

/** Tiles a plate holds; past this, the last one says how many more the panel lists. */
const TILES = 8;

/** The entrance: how long one plate falls, and how far apart they start. */
const FALL_MS = 900;
const STAGGER_MS = 90;

interface Hover {
  entity: Entity;
  /** Where the pointer is, for the card beside it. Absent from the panel, which says it all. */
  at?: { x: number; y: number };
}

/**
 * The architecture as layers: a stack of plates, from what the project does down to why it is
 * built this way. One layer is open at a time: the plates part to show what is on it, and the
 * panel lists all of it. Every plate stays where it can be picked (see `stackLayout`).
 */
export function StackView({ ix, onOpen }: Props) {
  const layers = useMemo(() => projectStack(ix), [ix]);
  const n = layers.length;
  // The open layer, by id: the docs may be read further meanwhile, and layers come in around it.
  const [picked, setPicked] = useState<string | null>(null);
  const open = Math.max(
    0,
    layers.findIndex((l) => l.id === picked),
  );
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
      setPicked(layers[Math.max(0, Math.min(n - 1, next))]?.id ?? null);
    },
    [layers, n],
  );

  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [n]);

  // Pointing at an item marks what it is connected to: on its own plate, and on the others.
  const [hover, setHover] = useState<Hover | null>(null);
  const linked = useMemo(() => {
    const ids = new Set<string>();
    if (!hover) return ids;
    for (const r of ix.out.get(hover.entity.id) ?? []) ids.add(r.target);
    for (const r of ix.in.get(hover.entity.id) ?? []) ids.add(r.source);
    return ids;
  }, [hover, ix]);
  useEffect(() => setHover(null), [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || document.querySelector("dialog[open]")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") go(open + 1);
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft") go(open - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, open]);

  // Scrolling over the stack moves a layer at a time.
  const lastWheel = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 8) return;
    const now = performance.now();
    if (now - lastWheel.current < 650) return;
    lastWheel.current = now;
    go(open + (e.deltaY > 0 ? 1 : -1));
  };

  if (!n) {
    return (
      <div className="view-empty">
        <h1>No layers yet</h1>
        <p>The docs don't describe features or components for Forma to stack.</p>
      </div>
    );
  }

  const layer = layers[open]!;
  const layout = size && stackLayout({ count: n, open, ...size });

  return (
    <>
      <section className="layers-panel glass" aria-label="The open layer">
        <header>
          <h2>
            <span className="layers-num" style={{ background: swatchFill(layer.swatch) }}>
              {open + 1}
            </span>
            {layer.title}
          </h2>
          <p title={layer.text}>{layer.text}</p>
        </header>
        <ul className="layers-list" key={layer.id} aria-label={`In ${layer.title}`}>
          {layer.entities.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className={cx(
                  "layers-item",
                  hover?.entity.id === e.id && "is-hovered",
                  linked.has(e.id) && "is-linked",
                )}
                title="Open on the map"
                onClick={() => onOpen(e.id)}
                onPointerEnter={() => setHover({ entity: e })}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover({ entity: e })}
                onBlur={() => setHover(null)}
              >
                <span
                  className="stack-tile-dot"
                  style={{ background: swatchFill(ENTITY_SWATCH[e.type]) }}
                />
                <span className="layers-item-text">
                  <span className="layers-item-name">{displayName(e)}</span>
                  {(e.attrs.summary ?? e.attrs.description) && (
                    <span className="layers-item-about">
                      {e.attrs.summary ?? e.attrs.description}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <footer className="layers-nav">
          <button type="button" className="btn" onClick={() => go(open - 1)} disabled={open === 0}>
            Back
          </button>
          <span className="layers-where">
            Layer {open + 1} of {n}
          </span>
          <button
            type="button"
            className="btn btn-ink"
            onClick={() => go(open + 1)}
            disabled={open === n - 1}
          >
            Next
          </button>
        </footer>
      </section>

      <div
        ref={stage}
        className={cx("layers-stage", phase !== "landed" && `is-${phase}`)}
        onWheel={onWheel}
        style={
          {
            "--fall": `${FALL_MS}ms`,
            "--stagger": `${STAGGER_MS}ms`,
            "--tilt": `${TILT}deg`,
            "--turn": `${TURN}deg`,
            "--plate-w": `${PLATE.width}px`,
            "--plate-h": `${PLATE.height}px`,
          } as React.CSSProperties
        }
      >
        {layout &&
          layers.map((l, i) => {
            const shown = l.entities.length > TILES ? l.entities.slice(0, TILES - 1) : l.entities;
            const more = l.entities.length - shown.length;
            const links = l.entities.filter((e) => linked.has(e.id)).length;
            return (
              <div
                key={l.id}
                className={cx(
                  "stack-row",
                  i === open && "is-open",
                  i !== open && links > 0 && "is-linked",
                )}
                style={
                  {
                    "--z": n - 1 - i,
                    "--x": `${layout.x}px`,
                    "--y": `${layout.ys[i]}px`,
                    "--scale": layout.scale,
                    "--light": SWATCHES[l.swatch][0],
                    "--deep": SWATCHES[l.swatch][1],
                  } as React.CSSProperties
                }
              >
                <div className="stack-layer" onClick={() => go(i)}>
                  <div className="stack-tiles">
                    {shown.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        // The panel has the same items for the keyboard and screen readers.
                        tabIndex={-1}
                        aria-hidden="true"
                        className={cx(
                          "stack-tile",
                          linked.has(e.id) && "is-linked",
                          hover?.entity.id === e.id && "is-hovered",
                        )}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onOpen(e.id);
                        }}
                        onPointerMove={(ev) =>
                          setHover({ entity: e, at: { x: ev.clientX, y: ev.clientY } })
                        }
                        onPointerLeave={() => setHover(null)}
                      >
                        <span
                          className="stack-tile-dot"
                          style={{ background: swatchFill(ENTITY_SWATCH[e.type]) }}
                        />
                        <span className="stack-tile-name">{displayName(e)}</span>
                      </button>
                    ))}
                    {more > 0 && (
                      <span className="stack-tile is-more">and {more} more in the list</span>
                    )}
                  </div>
                </div>
                {layout.names && (
                  <button
                    type="button"
                    className="stack-name"
                    aria-current={i === open ? "step" : undefined}
                    onClick={() => go(i)}
                    style={{ left: layout.names.x, top: layout.names.ys[i] }}
                  >
                    <span className="stack-name-title">{l.title}</span>
                    <span className="stack-name-count">
                      {links > 0 && i !== open ? `${links} linked` : l.entities.length}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
      </div>
      {hover?.at && <HoverCard ix={ix} entity={hover.entity} at={hover.at} />}
    </>
  );
}

/** What a tile is, by the pointer: its kind, a line about it, and what it connects to. */
function HoverCard({
  ix,
  entity: e,
  at,
}: {
  ix: ModelIndex;
  entity: Entity;
  at: { x: number; y: number };
}) {
  const about = e.attrs.summary ?? e.attrs.description;
  const links = connections(ix, e.id).slice(0, 3);
  // Kept on screen: it flips to the left of the pointer near the right edge.
  const flip = at.x > window.innerWidth - 320;
  return (
    <div
      className="stack-hover"
      role="tooltip"
      style={{
        left: flip ? undefined : at.x + 16,
        right: flip ? window.innerWidth - at.x + 16 : undefined,
        top: Math.min(at.y + 16, window.innerHeight - 180),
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
