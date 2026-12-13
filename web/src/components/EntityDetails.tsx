import { useLayoutEffect, useRef } from "react";
import { ModelSummary } from "./ModelSummary";
import type { Entity } from "../api";
import { isFromCode, kindOfEntity, swatchFill, swatchVars } from "../kinds";
import { langName, listOf, serviceKind } from "../codeModel";
import { connections, displayName, impact, type ModelIndex } from "../model";
import { sketchOf } from "../uiSpec";
import { SourceLink } from "./SourceLink";
import { UiPreview } from "./UiPreview";
import { WhoWorked } from "./People";
import { filesFor, useProjectHistory } from "../people";
import { ProgressBar, StatusBadge } from "./StatusBadge";

interface Props {
  ix: ModelIndex;
  entity: Entity;
  onEntity: (e: Entity) => void;
  onSource: (path: string, line: number) => void;
  onClose: () => void;
  /** Show what a change to this entity would affect. */
  showImpact?: boolean;
  /** What it is called on the other side: in the code for a doc part, in the docs for a code one. */
  elsewhere?: { items: Entity[]; onPick: (e: Entity) => void } | null;
}

/** Everything the model knows about one entity, with a source for each line. */
export function EntityDetails({
  ix,
  entity,
  onEntity,
  onSource,
  onClose,
  showImpact,
  elsewhere,
}: Props) {
  const e = entity;
  const kind = kindOfEntity(e);
  const code = isFromCode(e);
  const groups = connections(ix, e.id);
  const { dependents } = showImpact ? impact(ix, e.id) : { dependents: [] };
  const entityButton = (other: Entity) => (
    <button type="button" className="rail-entity" onClick={() => onEntity(other)}>
      <span
        className="rail-swatch"
        style={{ background: swatchFill(kindOfEntity(other).swatch) }}
      />
      <span>{displayName(other)}</span>
      <span className="muted">{kindOfEntity(other).label}</span>
    </button>
  );

  // Each one is read from its top, wherever the last was scrolled to.
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (root.current?.parentElement) root.current.parentElement.scrollTop = 0;
  }, [e.id]);

  return (
    <article ref={root} className="details" aria-label={`${displayName(e)}, ${kind.label}`}>
      <header className="details-head">
        <div className="details-tabrow">
          <span className="details-tab" style={swatchVars(kind.swatch)}>
            {kind.label}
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
        <div className="details-status" hidden={code}>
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

      {code && <InTheCode entity={e} />}

      {elsewhere && elsewhere.items.length > 0 && (
        <section className="details-section">
          <h3>{code ? "In the docs" : "In the code"}</h3>
          <ul className="details-list">
            {elsewhere.items.map((other) => (
              <li key={other.id}>
                <button
                  type="button"
                  className="rail-entity"
                  title={code ? "See it as the docs draw it" : "See it as the code draws it"}
                  onClick={() => elsewhere.onPick(other)}
                >
                  <span
                    className="rail-swatch"
                    style={{ background: swatchFill(kindOfEntity(other).swatch) }}
                  />
                  <span>{displayName(other)}</span>
                  <span className="muted">
                    {isFromCode(other) && other.attrs.folder
                      ? other.attrs.folder
                      : kindOfEntity(other).label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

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
            <p className="muted">
              {code ? "Nothing else in the code imports it." : "Nothing in the docs depends on it."}
            </p>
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
        <h3>{code ? "Files to start with" : "Where this comes from"}</h3>
        <ul className="src-list">
          {(code ? e.sources.filter((s) => !s.evidence.startsWith("read as")) : e.sources).map(
            (s, i) => (
              <li key={i}>
                <SourceLink anchor={s.anchor} onOpen={onSource} /> {s.evidence}
              </li>
            ),
          )}
        </ul>
      </section>

      {/* Last, so it coming in once the history is read moves nothing above it. */}
      <EntityPeople entity={e} others={elsewhere?.items ?? []} />
    </article>
  );
}

/** Where a part read from the code is, and how big; or for a service, how the code reaches it. */
function InTheCode({ entity: e }: { entity: Entity }) {
  if (e.attrs.kind === "service") {
    return (
      <section className="details-section">
        <h3>In the code</h3>
        <p>
          {e.name} is {serviceKind(e.attrs.service ?? "")}
          {e.attrs.via ? `, reached through ${e.attrs.via}` : ""}.
          {e.attrs.runs && (
            <>
              {" "}
              <code>{e.attrs.runs}</code> runs it.
            </>
          )}
        </p>
      </section>
    );
  }
  const folder = e.attrs.folder ?? "";
  const file = /\.\w+$/.test(folder) && !e.attrs.shallow;
  const files = Number(e.attrs.files ?? 0);
  const lines = Number(e.attrs.lines ?? 0);
  const langs = (e.attrs.langs ?? "").split(",").filter(Boolean).map(langName);
  const routes = Number(e.attrs.routes ?? 0);
  return (
    <section className="details-section">
      <h3>In the code</h3>
      <p>
        {file ? (
          <>
            One file, <code>{folder}</code>, of {lines.toLocaleString()} lines
          </>
        ) : (
          <>
            {e.attrs.shallow ? (e.attrs.rest ? "The rest of " : "The files directly in ") : ""}
            {folder ? <code>{folder}/</code> : e.attrs.shallow ? "the repo" : "The repo"}
            {e.attrs.shallow ? ", " : " holds "}
            {files.toLocaleString()} {files === 1 ? "file" : "files"} and {lines.toLocaleString()}{" "}
            lines
          </>
        )}
        {langs.length ? `, in ${listOf(langs)}` : ""}.
        {routes > 0 && ` It serves ${routes} ${routes === 1 ? "route" : "routes"}.`}
        {e.attrs.pkg && (
          <>
            {" "}
            Its package is <code>{e.attrs.pkg}</code>.
          </>
        )}
      </p>
    </section>
  );
}

/** Who worked on it, in a group project: its files, or its docs and the code that matches. */
function EntityPeople({ entity, others }: { entity: Entity; others: Entity[] }) {
  const { scan } = useProjectHistory();
  if (!scan) return null;
  const own = filesFor(scan, entity, null);
  // The other side's parts, when they are code: their files count too.
  const code = others.filter((o) => o.id.startsWith("code:"));
  const extra = code.flatMap((o) => filesFor(scan, o, null).files);
  const from =
    code.length && !entity.id.startsWith("code:")
      ? own.from.replace(/\.$/, ` and the code of ${code.map((c) => c.name).join(" and ")}.`)
      : own.from;
  return <WhoWorked files={[...own.files, ...extra]} from={from} />;
}
