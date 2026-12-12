import { useLayoutEffect, useRef } from "react";
import { ModelSummary } from "./ModelSummary";
import type { Entity } from "../api";
import { ENTITY_LABELS, ENTITY_SWATCH, swatchFill, swatchVars } from "../kinds";
import { connections, displayName, impact, type ModelIndex } from "../model";
import { sketchOf } from "../uiSpec";
import { SourceLink } from "./SourceLink";
import { UiPreview } from "./UiPreview";
import { ProgressBar, StatusBadge } from "./StatusBadge";

interface Props {
  ix: ModelIndex;
  entity: Entity;
  onEntity: (e: Entity) => void;
  onSource: (path: string, line: number) => void;
  onClose: () => void;
  /** Show what a change to this entity would affect. */
  showImpact?: boolean;
}

/** Everything the model knows about one entity, with a source for each line. */
export function EntityDetails({ ix, entity, onEntity, onSource, onClose, showImpact }: Props) {
  const e = entity;
  const groups = connections(ix, e.id);
  const { dependents } = showImpact ? impact(ix, e.id) : { dependents: [] };
  const entityButton = (other: Entity) => (
    <button type="button" className="rail-entity" onClick={() => onEntity(other)}>
      <span className="rail-swatch" style={{ background: swatchFill(ENTITY_SWATCH[other.type]) }} />
      <span>{displayName(other)}</span>
      <span className="muted">{ENTITY_LABELS[other.type]}</span>
    </button>
  );

  // Each one is read from its top, wherever the last was scrolled to.
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (root.current?.parentElement) root.current.parentElement.scrollTop = 0;
  }, [e.id]);

  return (
    <article
      ref={root}
      className="details"
      aria-label={`${displayName(e)}, ${ENTITY_LABELS[e.type]}`}
    >
      <header className="details-head">
        <div className="details-tabrow">
          <span className="details-tab" style={swatchVars(ENTITY_SWATCH[e.type])}>
            {ENTITY_LABELS[e.type]}
          </span>
          <button
            type="button"
            className="panel-close"
            onClick={onClose}
            aria-label="Close details"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" fill="none" />
            </svg>
          </button>
        </div>
        <h2>{displayName(e)}</h2>
        <div className="details-status">
          <StatusBadge status={e.status} />
          {e.type === "decision" && e.attrs.status && (
            <span className="muted">
              {e.attrs.status[0]!.toUpperCase() + e.attrs.status.slice(1)}
              {e.attrs.date ? ` on ${e.attrs.date}` : ""}
            </span>
          )}
          {e.progress && (
            <ProgressBar done={e.progress.done} total={e.progress.total} label="done" />
          )}
        </div>
        {e.aliases.length > 0 && (
          <p className="details-aliases muted">Also called {e.aliases.join(", ")}.</p>
        )}
      </header>

      {e.type === "ui-component" && sketchOf(e).drawable && (
        <section className="details-section">
          <h3>Preview</h3>
          <UiPreview entity={e} tokens={ix.model.tokens} onSource={onSource} />
        </section>
      )}

      <ModelSummary entity={e} className="details-summary" />

      {e.attrs.description && (
        <section className="details-section">
          <h3>Description</h3>
          <p>{e.attrs.description}</p>
        </section>
      )}

      {(e.items.length > 0 || e.facts.length > 0) && (
        <section className="details-section">
          <h3>What the docs say</h3>
          <ul className="details-notes">
            {e.items.map((it, i) => (
              <li key={`i${i}`}>
                {it.text} <SourceLink anchor={it.anchor} onOpen={onSource} />
              </li>
            ))}
            {e.facts.map((f, i) => (
              <li key={`f${i}`}>
                {f.key}: <strong>{f.value}</strong>{" "}
                <SourceLink anchor={f.anchor} onOpen={onSource} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {showImpact && (
        <section className="details-section">
          <h3>If this changes</h3>
          {dependents.length === 0 ? (
            <p className="muted">Nothing in the docs depends on it.</p>
          ) : (
            <>
              <p className="details-note">
                {dependents.length} {dependents.length === 1 ? "thing depends" : "things depend"} on
                it, marked on the map.
              </p>
              <ul className="details-list">
                {dependents.map(({ entity: d, depth }) => (
                  <li key={d.id}>
                    {entityButton(d)}
                    <span className="details-depth">{depth === 1 ? "directly" : "indirectly"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {groups.map(({ verb, items }) => (
        <section key={verb} className="details-section">
          <h3>{verb}</h3>
          <ul className="details-list">
            {items.map(({ entity: other, relation }) => {
              const src = relation.sources[0];
              return (
                <li key={other.id}>
                  {entityButton(other)}
                  {src && (
                    <SourceLink
                      anchor={src.anchor}
                      onOpen={onSource}
                      title={`${src.evidence}: open ${src.anchor.path} at line ${src.anchor.startLine}`}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <section className="details-section">
        <h3>Where this comes from</h3>
        <ul className="src-list">
          {e.sources.map((s, i) => (
            <li key={i}>
              <SourceLink anchor={s.anchor} onOpen={onSource} /> {s.evidence}
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
