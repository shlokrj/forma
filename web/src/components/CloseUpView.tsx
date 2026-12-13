import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entity, RelationType, SourceAnchor } from "../api";
import {
  closeUpLayout,
  neighbors,
  introFrom,
  partGroups,
  quoteFrom,
  rowsThatFit,
  startingPart,
  type Column,
  type Neighbor,
} from "../closeUp";
import { kindOfEntity, swatchFill } from "../kinds";

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
import { displayName, impact, type ModelIndex } from "../model";
import { cx } from "./DocMapView";
import { loadDoc } from "./DocPanel";
import { SourceLink } from "./SourceLink";
import { reduceMotion } from "../look";

interface Props {
  ix: ModelIndex;
  /** The part to show; the most connected component when nothing is picked. */
  selected: string | null;
  query: string;
  onSelect: (id: string) => void;
  onSource: (path: string, line: number) => void;
  onMap: (id: string) => void;
  onFeature: (id: string) => void;
}

/** Narrower than this, the columns stack and the arrows go. */
const SIDE_BY_SIDE = 620;

const VERB: Partial<Record<RelationType, string>> = {
  depends_on: "uses",
  designed_in: "is designed in",
  decided_by: "is decided by",
};

const Dot = ({ entity }: { entity: Entity }) => (
  <span className="closeup-dot" style={{ background: swatchFill(kindOfEntity(entity).swatch) }} />
);

/** What a doc says at a place, as plain words. Null until it is read, or if it can't be. */
function useDocText(at: SourceAnchor | undefined, read: typeof quoteFrom) {
  const [text, setText] = useState<{ of: string; text: string } | null>(null);
  const path = at?.path;
  const [first, last] = [at?.startLine ?? 0, at?.endLine ?? 0];
  const key = `${path}:${first}-${last}`;
  useEffect(() => {
    if (!path) return;
    let live = true;
    loadDoc(path).then(
      ({ content }) => {
        if (live) setText({ of: key, text: read(content, first, last) });
      },
      () => {
        // The link to the source still stands without its words.
      },
    );
    return () => {
      live = false;
    };
  }, [path, first, last, key, read]);
  return text?.of === key ? text.text : null;
}

/**
 * The architecture one part at a time: what relies on it on the left, what it relies on to the
 * right, and the docs' own words for each arrow. Picking a neighbour makes it the middle.
 */
export function CloseUpView({ ix, selected, query, onSelect, onSource, onMap, onFeature }: Props) {
  const groups = useMemo(() => partGroups(ix), [ix]);
  const part = (selected ? ix.byId.get(selected) : null) ?? startingPart(groups);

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
  }, []);

  // A picked neighbour slides from where it was into the middle.
  const from = useRef<DOMRect | null>(null);
  const pick = (id: string, el?: HTMLElement) => {
    from.current = el?.getBoundingClientRect() ?? null;
    onSelect(id);
  };

  // The list follows along, moving only when the part is out of its view.
  const list = useRef<HTMLDivElement>(null);
  const id = part?.id;
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]");
    if (!box || !row) return;
    const [b, r] = [box.getBoundingClientRect(), row.getBoundingClientRect()];
    if (r.top < b.top || r.bottom > b.bottom)
      box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  }, [id]);

  const q = query.trim().toLowerCase();
  const matching = q
    ? groups
        .map((g) => ({
          ...g,
          parts: g.parts.filter((p) =>
            [p.entity.name, ...p.entity.aliases].some((s) => s.toLowerCase().includes(q)),
          ),
        }))
        .filter((g) => g.parts.length)
    : groups;

  if (!part) return null;
  return (
    <>
      <nav className="closeup-panel glass" aria-label="Parts">
        <p className="closeup-panel-head">
          <span>Parts</span>
          <span>Connections</span>
        </p>
        <div ref={list} className="closeup-list">
          {matching.length === 0 && <p className="closeup-none">No part has that name.</p>}
          {matching.map((g) => (
            <section key={g.key}>
              <h2>
                {cap(g.plural)} <span>{g.parts.length}</span>
              </h2>
              {g.parts.map(({ entity, links }) => (
                <button
                  key={entity.id}
                  type="button"
                  className="closeup-part"
                  aria-current={entity.id === part.id || undefined}
                  title={displayName(entity)}
                  onClick={() => pick(entity.id)}
                >
                  <Dot entity={entity} />
                  <span className="closeup-part-name">{displayName(entity)}</span>
                  <span className="closeup-part-links">{links || "none"}</span>
                </button>
              ))}
            </section>
          ))}
        </div>
      </nav>

      {/* Phones have no room for the list. */}
      <select
        className="closeup-select glass"
        aria-label="Part to show"
        value={part.id}
        onChange={(e) => pick(e.target.value)}
      >
        {groups.map((g) => (
          <optgroup key={g.key} label={cap(g.plural)}>
            {g.parts.map(({ entity }) => (
              <option key={entity.id} value={entity.id}>
                {displayName(entity)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <div ref={stage} className="closeup-stage">
        {size && (
          <Around
            key={part.id}
            ix={ix}
            part={part}
            size={size}
            from={from}
            onPick={pick}
            onSource={onSource}
            onMap={onMap}
            onFeature={onFeature}
          />
        )}
      </div>
    </>
  );
}

/** One part with its neighbours. Mounted afresh for each part, so paging starts over. */
function Around({
  ix,
  part,
  size,
  from,
  onPick,
  onSource,
  onMap,
  onFeature,
}: {
  ix: ModelIndex;
  part: Entity;
  size: { width: number; height: number };
  from: React.RefObject<DOMRect | null>;
  onPick: (id: string, el: HTMLElement) => void;
} & Pick<Props, "onSource" | "onMap" | "onFeature">) {
  const { users, uses } = useMemo(() => neighbors(ix, part.id), [ix, part.id]);
  const reached = useMemo(() => impact(ix, part.id).dependents.length, [ix, part.id]);
  const wide = size.width >= SIDE_BY_SIDE;
  const layout = wide ? closeUpLayout({ ...size, users: users.length, uses: uses.length }) : null;
  const rows = layout?.rows ?? rowsThatFit(0) + 1;

  // The connection explained under the card: the last one pointed at, so its source can be reached.
  const [shown, setShown] = useState<Neighbor | null>(uses[0] ?? users[0] ?? null);

  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const start = from.current;
    from.current = null;
    const el = card.current;
    if (!el || reduceMotion()) return;
    if (!start || !wide) {
      el.animate(
        [
          { opacity: 0, transform: "scale(0.97)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 320,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        },
      );
      return;
    }
    const end = el.getBoundingClientRect();
    const dx = start.left + start.width / 2 - (end.left + end.width / 2);
    const dy = start.top + start.height / 2 - (end.top + end.height / 2);
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)`, opacity: 0.4 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    // Only on arrival: resizing must not replay it.
  }, []);

  const src = part.sources[0];
  const given = part.attrs.summary ?? part.attrs.description;
  const said = useDocText(given ? undefined : src?.anchor, introFrom);
  const about = given ?? said;
  const column = (side: "users" | "uses") => (
    <Side
      title={side === "users" ? "Relies on it" : "It relies on"}
      none={
        side === "users"
          ? "Nothing in the docs relies on it."
          : "The docs name nothing it relies on."
      }
      list={side === "users" ? users : uses}
      rows={rows}
      at={layout?.[side]}
      cardMiddle={layout ? layout.card.y + layout.card.height / 2 : 0}
      shown={shown}
      onShow={setShown}
      onPick={onPick}
    />
  );

  return (
    <div className={cx("closeup", !wide && "is-stacked")}>
      {column("users")}
      <article
        ref={card}
        className="closeup-card"
        aria-label={displayName(part)}
        style={
          layout
            ? {
                left: layout.card.x,
                top: layout.card.y,
                width: layout.card.width,
                height: layout.card.height,
              }
            : undefined
        }
      >
        <p className="closeup-kind">
          <Dot entity={part} />
          {kindOfEntity(part).label}
          {src && <SourceLink anchor={src.anchor} onOpen={onSource} />}
        </p>
        <h1 title={displayName(part)}>{displayName(part)}</h1>
        {about && (
          <p className="closeup-about" title={about}>
            {about}
          </p>
        )}
        <footer>
          <p>
            {reached === 0
              ? "Changing it affects nothing else."
              : `Changing it can affect ${reached} other ${reached === 1 ? "part" : "parts"}.`}
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => (part.type === "feature" ? onFeature(part.id) : onMap(part.id))}
          >
            {part.type === "feature" ? "Open the feature" : "Show on the map"}
          </button>
        </footer>
      </article>
      <div
        className="closeup-words"
        style={
          layout
            ? {
                left: layout.card.x,
                top: layout.words.y,
                width: layout.card.width,
                height: layout.words.height,
              }
            : undefined
        }
      >
        {shown && <Words part={part} shown={shown} ix={ix} onSource={onSource} />}
      </div>
      {column("uses")}
    </div>
  );
}

/** A column of neighbours, a page at a time, with an arrow for each. */
function Side({
  title,
  none,
  list,
  rows,
  at,
  cardMiddle,
  shown,
  onShow,
  onPick,
}: {
  title: string;
  none: string;
  list: Neighbor[];
  rows: number;
  /** Where the column goes; absent when the columns are stacked. */
  at?: Column;
  cardMiddle: number;
  shown: Neighbor | null;
  onShow: (n: Neighbor) => void;
  onPick: (id: string, el: HTMLElement) => void;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(list.length / rows);
  // A taller window fits more to a page, so there may now be fewer pages.
  const now = Math.min(page, Math.max(0, pages - 1));
  const visible = list.slice(now * rows, (now + 1) * rows);
  const isShown = (n: Neighbor) => shown?.relation.id === n.relation.id;

  if (!list.length) {
    return (
      <p
        className="closeup-side is-empty"
        style={at && { left: at.x, width: at.width, top: cardMiddle, translate: "0 -50%" }}
      >
        {none}
      </p>
    );
  }
  return (
    <>
      {at && (
        <svg className="closeup-arrows" aria-hidden="true">
          {/* The one being explained is drawn last, over the others. */}
          {visible
            .map((n, i) => ({ n, d: at.paths[i]! }))
            .sort((a, b) => Number(isShown(a.n)) - Number(isShown(b.n)))
            .map(({ n, d }) => (
              <g
                key={n.relation.id}
                className={cx(`rel-${n.relation.type}`, isShown(n) && "is-on")}
              >
                <path className="closeup-line" d={d} />
                <path
                  className="closeup-tip"
                  d="M0 -4.5L7 0L0 4.5Z"
                  transform={`translate(${d.split(" ").slice(-2).join(" ")})`}
                />
              </g>
            ))}
        </svg>
      )}
      <section
        className="closeup-side"
        aria-label={title}
        style={at && { left: at.x, width: at.width, top: at.top }}
      >
        <h2>
          {title} <span>{list.length}</span>
        </h2>
        {/* Full height even on a short last page, so the pager stays under the pointer. */}
        <ul style={{ height: Math.min(list.length, rows) * 60 - 8 }}>
          {visible.map((n) => (
            <li key={n.relation.id}>
              <button
                type="button"
                className={cx("closeup-row", isShown(n) && "is-on")}
                title={displayName(n.entity)}
                onPointerEnter={() => onShow(n)}
                onFocus={() => onShow(n)}
                onClick={(e) => onPick(n.entity.id, e.currentTarget)}
              >
                <Dot entity={n.entity} />
                <span className="closeup-row-text">
                  <span className="closeup-row-name">{displayName(n.entity)}</span>
                  <span className="closeup-row-kind">{kindOfEntity(n.entity).label}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <div className="closeup-pager">
            <button
              type="button"
              aria-label="Earlier ones"
              disabled={now === 0}
              onClick={() => setPage(now - 1)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M10 3.5L5.5 8l4.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  fill="none"
                />
              </svg>
            </button>
            <span>
              {now * rows + 1} to {now * rows + visible.length} of {list.length}
            </span>
            <button
              type="button"
              aria-label="More"
              disabled={now === pages - 1}
              onClick={() => setPage(now + 1)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M6 3.5L10.5 8L6 12.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  fill="none"
                />
              </svg>
            </button>
          </div>
        )}
      </section>
    </>
  );
}

/** Says a connection as a sentence, with what the docs say for it and where. */
function Words({
  ix,
  part,
  shown,
  onSource,
}: {
  ix: ModelIndex;
  part: Entity;
  shown: Neighbor;
  onSource: (path: string, line: number) => void;
}) {
  const { relation } = shown;
  const name = (id: string) => displayName(ix.byId.get(id) ?? part);
  // A sentence says more than an arrow in a diagram.
  const source =
    relation.sources.find((s) => s.evidence !== "diagram arrow") ?? relation.sources[0];
  const drawn = source?.evidence === "diagram arrow";
  const quote = useDocText(drawn ? undefined : source?.anchor, quoteFrom);

  return (
    <>
      <p className="closeup-says">
        <strong>{name(relation.source)}</strong> {VERB[relation.type]}{" "}
        <strong>{name(relation.target)}</strong>
      </p>
      <p className="closeup-quote">
        {drawn ? "Drawn as an arrow in the diagram." : quote && `“${quote}”`}
      </p>
      {source && <SourceLink anchor={source.anchor} onOpen={onSource} />}
    </>
  );
}
