import { useEffect, useMemo, useState } from "react";
import type { IdeaPart, Landed } from "../api";
import { layoutParts, PART_H, PART_W } from "../ideaLayout";
import { ENTITY_SWATCH, SWATCHES } from "../kinds";
import { useNarrow } from "../narrow";
import { cx } from "./DocMapView";

const listing = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * The parts an idea needs and what uses what. Pick one to read its job; double-click one to change
 * it, or the room around them to add one.
 */
export function IdeaMap({
  parts,
  onChange,
  onAdd,
  onRemove,
  onUndo,
  drawn,
  more = [],
}: {
  parts: IdeaPart[];
  /** Following the folder: each part and the name the docs give it, null until they do. */
  drawn?: Landed[] | null;
  /** Parts the docs have that the idea doesn't. */
  more?: string[];
  onChange: (name: string) => void;
  onAdd: () => void;
  onRemove: (name: string) => void;
  onUndo: () => void;
}) {
  const narrow = useNarrow();
  const { nodes, arrows, w, h } = useMemo(() => layoutParts(parts), [parts]);
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  useEffect(() => setPicked(null), [parts]);

  const following = drawn !== undefined;
  const inDocs = (name: string) => drawn?.find((d) => d.name === name)?.in ?? null;
  const landed = drawn?.filter((d) => d.in).length ?? 0;
  const usedBy = (name: string) => parts.filter((p) => p.uses.includes(name)).map((p) => p.name);

  if (!parts.length)
    return <p className="muted">Nothing yet. Add the parts it needs, such as an app or a store.</p>;

  // Cards scaled down to a phone's width can't be read; the same facts as a list can.
  if (narrow) {
    return (
      <ul className="req-list">
        {parts.map((p) => (
          <li key={p.name} className="idea-row">
            <strong>{p.name}</strong>
            <span>
              {p.what}
              {p.uses.length > 0 && <span className="muted"> Uses {listing(p.uses)}.</span>}
              {following && drawn && (
                <span className="idea-landed">
                  {inDocs(p.name) ? " In the docs." : " Not in the docs yet."}
                </span>
              )}
            </span>
            <button
              type="button"
              className="link-btn"
              aria-label={`Change ${p.name}`}
              onClick={() => onChange(p.name)}
            >
              Change
            </button>
          </li>
        ))}
      </ul>
    );
  }

  const at = over ?? picked;
  const shown = at ? parts.find((p) => p.name === at) : undefined;
  const near = (name: string) =>
    !shown || name === shown.name || shown.uses.includes(name) || usedBy(shown.name).includes(name);

  return (
    <figure
      className="idea-map"
      onDoubleClick={(e) => {
        getSelection()?.removeAllRanges();
        if (!(e.target as Element).closest(".idea-part, figcaption")) onAdd();
      }}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: w }}
        role="group"
        aria-label="The parts and what uses what"
      >
        <defs>
          <marker
            id="idea-arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0,0.5 L7.5,4 L0,7.5 z" className="arrow-tip" />
          </marker>
          <radialGradient id="idea-part-dot" cx="0.28" cy="0.22" r="1">
            <stop offset="0" stopColor={SWATCHES[ENTITY_SWATCH.component][0]} />
            <stop offset="1" stopColor={SWATCHES[ENTITY_SWATCH.component][1]} />
          </radialGradient>
        </defs>
        {arrows.map((a) => (
          <path
            // One that takes another way is drawn anew, once the cards are there.
            key={`${a.from}>${a.to} ${a.d}`}
            className={cx(
              "idea-arrow",
              shown && a.from !== shown.name && a.to !== shown.name && "is-dim",
            )}
            d={a.d}
            pathLength={1}
            markerEnd="url(#idea-arrow)"
            style={{ "--col": a.col } as React.CSSProperties}
          />
        ))}
        {nodes.map(({ part, x, y, col, lines }) => (
          <g
            key={part.name}
            className={cx(
              "idea-part",
              !near(part.name) && "is-dim",
              picked === part.name && "is-picked",
              following && !inDocs(part.name) && "is-waiting",
            )}
            style={{ "--col": col, transform: `translate(${x}px, ${y}px)` } as React.CSSProperties}
            role="button"
            tabIndex={0}
            aria-pressed={picked === part.name}
            aria-label={part.name}
            onPointerEnter={(e) => e.pointerType === "mouse" && setOver(part.name)}
            onPointerLeave={() => setOver(null)}
            onClick={() => setPicked((p) => (p === part.name ? null : part.name))}
            onDoubleClick={() => {
              setPicked(part.name);
              onChange(part.name);
            }}
            onKeyDown={(e) => {
              const here = picked === part.name;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                // Enter on one already picked goes on to changing it.
                if (here && e.key === "Enter") onChange(part.name);
                else setPicked(here ? null : part.name);
              } else if (e.key === "Escape") setPicked(null);
              else if (here && (e.key === "Delete" || e.key === "Backspace")) {
                e.preventDefault();
                setRemoved(part.name);
                setOver(null);
                onRemove(part.name);
              }
            }}
          >
            <g className="idea-part-card">
              <rect width={PART_W} height={PART_H} rx={14} />
              <circle cx={19} cy={PART_H / 2} r={5} style={{ fill: "url(#idea-part-dot)" }} />
              {lines.map((line, i) => (
                <text key={i} x={33} y={PART_H / 2 + 5 + (i - (lines.length - 1) / 2) * 17}>
                  {line}
                </text>
              ))}
            </g>
          </g>
        ))}
      </svg>
      {/* Two lines are always kept for this, so nothing under the map moves. */}
      <figcaption aria-live="polite">
        {shown ? (
          <>
            <strong>{shown.name}.</strong> {shown.what}
            {following && drawn && (
              <span className="muted">
                {" "}
                {inDocs(shown.name)
                  ? inDocs(shown.name) === shown.name
                    ? "In the docs."
                    : `In the docs as ${inDocs(shown.name)}.`
                  : "Not in the docs yet."}
              </span>
            )}
            {usedBy(shown.name).length > 0 && (
              <span className="muted"> Used by {listing(usedBy(shown.name))}.</span>
            )}{" "}
            {picked === shown.name && (
              <button type="button" className="link-btn" onClick={() => onChange(shown.name)}>
                Change it
              </button>
            )}
          </>
        ) : removed && !parts.some((p) => p.name === removed) ? (
          <>
            <strong>{removed}</strong> is gone.{" "}
            <button type="button" className="link-btn" onClick={onUndo}>
              Undo
            </button>
          </>
        ) : following ? (
          <span className="muted">
            {!drawn
              ? "Reading the folder…"
              : `${landed} of ${parts.length} ${parts.length === 1 ? "part is" : "parts are"} in the docs so far. Outlined ones aren't yet.`}
            {drawn && more.length > 0 && ` The docs also have ${listing(more)}.`}
          </span>
        ) : (
          <span className="muted">
            An arrow points from a part to what it uses. Click a part to read its job, or
            double-click to change it.
          </span>
        )}
      </figcaption>
    </figure>
  );
}
