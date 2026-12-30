import { ModelSummary } from "./ModelSummary";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Entity, Finding, ScanPayload } from "../api";
import { indexFindings, isAlert, lineKey, VERIFY_LABELS, type FindingIndex } from "../checks";
import { ENTITY_LABELS, ENTITY_SWATCH, swatchFill, swatchVars } from "../kinds";
import {
  entityRoute,
  featureWorkspace,
  type FeatureWorkspace,
  type ModelIndex,
  type TrackedTask,
} from "../model";
import type { Route } from "../route";
import { featureTour, RAIL_STOPS } from "../featureTour";
import { sketchOf } from "../uiSpec";
import { SourceLink } from "./SourceLink";
import { UiPreview } from "./UiPreview";
import { ProgressBar, StatusBadge } from "./StatusBadge";
import { TourCard } from "./TourCard";
import { Presence } from "./Presence";
import { withTransition } from "../transition";
import { cx } from "./DocMapView";
import { useMatchCursor, type MatchState, type SearchStep } from "../search";
import { useListKeys } from "./Shortcuts";
import { reduceMotion } from "../look";
import { PlayMark } from "./SiteBar";
import { WhoWorked } from "./People";
import { filesFor } from "../people";
import { EmptyMark } from "./Icon";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  /** The project read from its code, to find the code a feature is built in. */
  codeIx?: ModelIndex;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  query: string;
  step: SearchStep;
  onMatchCount: (m: MatchState | null) => void;
}

/** Features below this confidence are probably narrative sections, not features. */
const SURE = 0.6;

const STATUS_GROUPS: { label: string; statuses: Entity["status"][] }[] = [
  { label: "In progress", statuses: ["in-progress"] },
  { label: "Not started", statuses: ["planned", "open"] },
  { label: "Done", statuses: ["done"] },
  { label: "No status yet", statuses: ["unknown"] },
];

/** How many docs to list before "Show all". */
const DOCS_SHOWN = 4;

export function FeaturesView({
  scan,
  ix,
  codeIx,
  route,
  navigate,
  query,
  step,
  onMatchCount,
}: Props) {
  const features = useMemo(() => ix.model.entities.filter((e) => e.type === "feature"), [ix]);
  const fi = useMemo(() => indexFindings(ix, scan.verification.findings), [ix, scan]);
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      q
        ? features.filter(
            (f) =>
              f.name.toLowerCase().includes(q) ||
              f.aliases.some((a) => a.toLowerCase().includes(q)),
          )
        : features,
    [features, q],
  );

  const sure = shown.filter((f) => f.confidence >= SURE);
  const possible = shown.filter((f) => f.confidence < SURE);
  // With nothing picked, open the first feature as the list shows it: grouped by status.
  const listed = STATUS_GROUPS.flatMap(({ statuses }) =>
    sure.filter((f) => statuses.includes(f.status)),
  );
  // Enter in the search box opens each match in the order the list shows them.
  const matchList = useMemo(
    () => (q ? [...listed, ...possible].map((f) => f.id) : null),
    [q, listed, possible],
  );
  useMatchCursor(
    matchList,
    step,
    (id) => navigate({ entity: id }, { replace: true }),
    onMatchCount,
  );
  const selectedId = route.entity?.startsWith("feature:")
    ? route.entity
    : (listed[0] ?? possible[0])?.id;
  const ws = selectedId ? featureWorkspace(ix, selectedId) : null;
  useListKeys(
    [...listed, ...possible].map((f) => f.id),
    selectedId,
    (id) => navigate({ entity: id }, { replace: true }),
  );

  // The tour of the open feature: each stop scrolls its part of the page into view and lights it.
  const tour = useMemo(
    () => (ws ? featureTour(ws, (id) => fi.byEntity.get(id)) : []),
    [selectedId, ix, fi],
  );
  const [stepIx, setStepIx] = useState<number | null>(null);
  const article = useRef<HTMLElement>(null);
  useEffect(() => setStepIx(null), [selectedId]);
  useEffect(() => {
    const root = article.current;
    if (!root) return;
    root.querySelectorAll(".is-tour-focus").forEach((el) => el.classList.remove("is-tour-focus"));
    const step = stepIx === null ? null : tour[stepIx];
    if (!step) return;
    const targets = step.focus.flatMap((f) => [...root.querySelectorAll(`[data-tour="${f}"]`)]);
    targets.forEach((el) => el.classList.add("is-tour-focus"));
    targets[0]?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
  }, [stepIx, tour]);

  const openSource = (doc: string, line: number) => navigate({ doc, line });
  const openEntity = (e: Entity) => {
    const dest = entityRoute(ix, e);
    if (dest) navigate(dest);
    else openSource(e.sources[0]!.anchor.path, e.sources[0]!.anchor.startLine);
  };

  if (features.length === 0) {
    return (
      <main className="view-empty">
        <EmptyMark name="features" />
        <h1>No features found yet</h1>
        <p>
          Forma reads features from spec docs: each section of a spec becomes a feature, and its
          checkboxes or bullets under a "Requirements" heading become its requirements. Add a spec,
          or set <code>kind: spec</code> in a doc's front matter.
        </p>
        {ix.model.entities.some((e) => e.type === "milestone") && (
          <>
            <p>Until then, the roadmap shows what is planned and what is done.</p>
            <button
              type="button"
              className="btn"
              onClick={() => navigate({ view: "timeline", entity: null })}
            >
              Open the timeline
            </button>
          </>
        )}
      </main>
    );
  }

  const item = (f: Entity) => (
    <li key={f.id}>
      <button
        type="button"
        className="entity-item"
        aria-current={f.id === selectedId ? "true" : undefined}
        data-list-id={f.id}
        onClick={() => navigate({ entity: f.id })}
      >
        <span className="entity-item-name" title={f.name}>
          {f.name}
        </span>
        {(fi.alertsByFeature.get(f.id)?.length ?? 0) > 0 && (
          <span
            className="alert-count"
            title={`${fi.alertsByFeature.get(f.id)!.length} discrepancies with the code`}
          >
            {fi.alertsByFeature.get(f.id)!.length}
          </span>
        )}
        {f.progress ? (
          <span className="entity-item-meta">
            <span className="mini-bar" aria-hidden="true">
              <span style={{ width: `${(f.progress.done / f.progress.total) * 100}%` }} />
            </span>
            {f.progress.done}/{f.progress.total}
          </span>
        ) : null}
      </button>
    </li>
  );

  return (
    <div className="split">
      <nav className="entity-list" aria-label="Features">
        {sure.length === 0 && possible.length === 0 && (
          <p className="muted">No features match “{query.trim()}”.</p>
        )}
        {STATUS_GROUPS.map(({ label, statuses }) => {
          const list = sure.filter((f) => statuses.includes(f.status));
          if (list.length === 0) return null;
          return (
            <section key={label}>
              <h2>
                {label} <span className="entity-list-count">{list.length}</span>
              </h2>
              <ul>{list.map(item)}</ul>
            </section>
          );
        })}
        {possible.length > 0 && (
          <>
            <h2>Possible features</h2>
            <p className="entity-list-note">
              Spec sections with no requirements that no other doc points to.
            </p>
            <ul>{possible.map(item)}</ul>
          </>
        )}
      </nav>
      <main className="entity-main" aria-label="Feature">
        {ws ? (
          <article
            className={cx("ws", stepIx !== null && "is-touring")}
            key={ws.feature.id}
            ref={article}
          >
            <header className="ws-head" style={swatchVars(ENTITY_SWATCH.feature)} data-tour="head">
              <span className="ws-tab">feature</span>
              <div className="ws-titlerow">
                <h1>{ws.feature.name}</h1>
                <StatusBadge status={ws.feature.status} />
              </div>
              <ModelSummary entity={ws.feature} className="ws-summary" />
              {ws.feature.progress && (
                <ProgressBar
                  done={ws.feature.progress.done}
                  total={ws.feature.progress.total}
                  label={ws.feature.progress.of === "tasks" ? "tasks done" : "requirements done"}
                />
              )}
              <WorkspaceStats ws={ws} />
              {tour.length > 1 && (
                // It becomes the tour's card and back; its place is kept, so the page holds still.
                <button
                  type="button"
                  className={cx("btn btn-ink ws-tour", stepIx !== null && "is-away")}
                  style={{ viewTransitionName: stepIx !== null ? undefined : "tour" }}
                  onClick={() => withTransition(() => setStepIx(0), "tour")}
                >
                  <PlayMark />
                  Walk me through it
                </button>
              )}
              <FeatureAlerts
                alerts={fi.alertsByFeature.get(ws.feature.id) ?? []}
                onSource={openSource}
                onAll={() => navigate({ view: "checks" })}
              />
              <p className="ws-meta">
                {ws.feature.aliases.length > 0 && (
                  <>Also called {ws.feature.aliases.join(", ")}. </>
                )}
                Described in {ws.docs.length} {ws.docs.length === 1 ? "doc" : "docs"}:{" "}
                <DocList docs={ws.docs} onOpen={(d) => navigate({ doc: d, line: null })} />.
                {ws.feature.confidence < SURE && (
                  <>
                    {" "}
                    This may not be a feature: it has no requirements and no other doc mentions it.
                  </>
                )}
              </p>
            </header>

            <div className="ws-grid">
              <div className="ws-col">
                <section className="ws-section" aria-labelledby="ws-req" data-tour="req">
                  <h2 id="ws-req">Requirements</h2>
                  {ws.requirements.length === 0 ? (
                    <p className="muted">
                      No requirements found. Forma reads checkboxes, and bullets under a heading
                      like "Requirements" or "Acceptance criteria".
                    </p>
                  ) : (
                    <ul className="req-list">
                      {ws.requirements.map(({ requirement, tasks, mentionedIn }) => (
                        <li key={requirement.id} className={`req req-${requirement.status}`}>
                          <span className="req-check" aria-hidden="true" />
                          <div className="req-body">
                            <p className="req-text">
                              <span className="sr-only">
                                {requirement.status === "done"
                                  ? "Done: "
                                  : requirement.status === "open"
                                    ? "Not done: "
                                    : ""}
                              </span>
                              {requirement.name}
                            </p>
                            <VerifyMark
                              findings={fi.byEntity.get(requirement.id)}
                              onSource={openSource}
                            />
                            {(tasks.length > 0 || mentionedIn.length > 0) && (
                              <p className="req-trace">
                                {tasks.map((t) => (
                                  <TaskTrace key={t.task.id} t={t} onEntity={openEntity} />
                                ))}
                                {mentionedIn.map((e) => (
                                  <button
                                    key={e.id}
                                    type="button"
                                    className="chip"
                                    onClick={() => openEntity(e)}
                                  >
                                    Mentioned {e.attrs.date ?? e.name}
                                  </button>
                                ))}
                              </p>
                            )}
                          </div>
                          <SourceLink anchor={requirement.sources[0]!.anchor} onOpen={openSource} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <TaskGroups ws={ws} fi={fi} onSource={openSource} />

                {ws.feature.facts.length > 0 && (
                  <section className="ws-section" aria-labelledby="ws-facts" data-tour="facts">
                    <h2 id="ws-facts">What the docs state</h2>
                    <table className="facts">
                      <tbody>
                        {ws.feature.facts.map((f, i) => (
                          <tr key={i}>
                            <th scope="row">{f.key}</th>
                            <td>{f.value}</td>
                            <td className="facts-check">
                              <VerifyMark
                                findings={fi.valuesByLine.get(lineKey(f.anchor))}
                                onSource={openSource}
                                short
                              />
                            </td>
                            <td className="facts-src">
                              <SourceLink anchor={f.anchor} onOpen={openSource} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}

                {ws.events.length > 0 && (
                  <section className="ws-section" aria-labelledby="ws-log" data-tour="log">
                    <h2 id="ws-log">Progress log</h2>
                    <ol className="log">
                      {ws.events.map(({ event, items }) => (
                        <li key={event.id}>
                          <span className="log-date">{event.attrs.date ?? event.name}</span>
                          <ul>
                            {(items.length ? items : event.items.slice(0, 1)).map((it, i) => (
                              <li key={i}>
                                {it.text} <SourceLink anchor={it.anchor} onOpen={openSource} />
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}

                <section className="ws-section" aria-labelledby="ws-src" data-tour="sources">
                  <h2 id="ws-src">Where this comes from</h2>
                  <ul className="src-list">
                    {ws.feature.sources.map((s, i) => (
                      <li key={i}>
                        <SourceLink anchor={s.anchor} onOpen={openSource} /> {s.evidence}
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <aside className="ws-rail">
                <RailGroup title="Design" empty="No design linked or mentioned." tour="design">
                  {ws.designs.map((d) => (
                    <div key={d.id} className="design-card">
                      <button type="button" className="rail-entity" onClick={() => openEntity(d)}>
                        <span
                          className="rail-swatch"
                          style={{ background: swatchFill(ENTITY_SWATCH[d.type]) }}
                        />
                        {d.name}
                      </button>
                      {sketchOf(d).drawable ? (
                        <UiPreview entity={d} tokens={ix.model.tokens} onSource={openSource} />
                      ) : (
                        d.items.length > 0 && (
                          <ul className="design-items">
                            {d.items.slice(0, 8).map((it, i) => (
                              <li key={i}>
                                {it.text} <SourceLink anchor={it.anchor} onOpen={openSource} />
                              </li>
                            ))}
                          </ul>
                        )
                      )}
                    </div>
                  ))}
                </RailGroup>
                <RailGroup
                  title="Depends on"
                  empty="No components linked or mentioned."
                  tour="deps"
                >
                  {ws.components.map(({ component, decisions }) => (
                    <div key={component.id}>
                      <button
                        type="button"
                        className="rail-entity"
                        onClick={() => openEntity(component)}
                      >
                        <span
                          className="rail-swatch"
                          style={{ background: swatchFill(ENTITY_SWATCH.component) }}
                        />
                        {component.name}
                      </button>
                      {decisions.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="rail-sub"
                          onClick={() => openEntity(d)}
                        >
                          Decided in {d.aliases.find((a) => /^ADR/i.test(a)) ?? "a decision"}:{" "}
                          {d.name}
                        </button>
                      ))}
                    </div>
                  ))}
                  {ws.decisions.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className="rail-entity"
                      onClick={() => openEntity(d)}
                    >
                      <span
                        className="rail-swatch"
                        style={{ background: swatchFill(ENTITY_SWATCH.decision) }}
                      />
                      {d.name}
                    </button>
                  ))}
                </RailGroup>
                <RailGroup title="Planned in" empty="Not on a roadmap yet." tour="plan">
                  {ws.milestones.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="rail-entity"
                      onClick={() => openEntity(m)}
                    >
                      <span
                        className="rail-swatch"
                        style={{ background: swatchFill(ENTITY_SWATCH.milestone) }}
                      />
                      <span>{m.name}</span>
                      <StatusBadge status={m.status} />
                    </button>
                  ))}
                </RailGroup>
                {ws.related.length > 0 && (
                  <RailGroup title="Related" empty="" tour="related">
                    {ws.related.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        className="rail-entity"
                        onClick={() => openEntity(e)}
                      >
                        <span
                          className="rail-swatch"
                          style={{ background: swatchFill(ENTITY_SWATCH[e.type]) }}
                        />
                        {e.name}
                        <span className="muted"> {ENTITY_LABELS[e.type]}</span>
                      </button>
                    ))}
                  </RailGroup>
                )}
                <FeaturePeople scan={scan} ws={ws} codeIx={codeIx ?? null} />
              </aside>
            </div>
          </article>
        ) : (
          <p className="view-empty">Pick a feature.</p>
        )}
        <Presence>
          {ws && stepIx !== null && tour[stepIx] && (
            <div
              style={{ viewTransitionName: "tour" }}
              className={cx(
                "feature-tour",
                tour[stepIx].focus.some((f) => RAIL_STOPS.includes(f)) && "is-left",
              )}
            >
              <TourCard
                steps={tour}
                index={stepIx}
                onIndex={setStepIx}
                onClose={() => withTransition(() => setStepIx(null), "tour")}
                onSource={openSource}
                label={`Tour of ${ws.feature.name}`}
              />
            </div>
          )}
        </Presence>
      </main>
    </div>
  );
}

function TaskTrace({ t, onEntity }: { t: TrackedTask; onEntity: (e: Entity) => void }) {
  const done = t.task.status === "done";
  return (
    <button type="button" className="chip" onClick={() => onEntity(t.task)}>
      {done ? "Done" : "Planned"}: {t.task.name}
      {t.milestone ? ` (${t.milestone.name})` : ""}
    </button>
  );
}

function RailGroup({
  title,
  empty,
  tour,
  children,
}: {
  title: string;
  empty: string;
  /** The tour stop this group is, if any. */
  tour?: string;
  children: React.ReactNode;
}) {
  const has = Array.isArray(children) ? children.flat().some(Boolean) : Boolean(children);
  return (
    <section className="rail-group" data-tour={tour}>
      <h2>{title}</h2>
      {has ? children : empty ? <p className="muted">{empty}</p> : null}
    </section>
  );
}

function WorkspaceStats({ ws }: { ws: FeatureWorkspace }) {
  const tasks = allTasks(ws);
  const done = tasks.filter((t) => t.task.status === "done").length;
  const stats = [
    { label: "Requirements", value: String(ws.requirements.length) },
    { label: "Tasks", value: tasks.length ? `${done} of ${tasks.length} done` : "0" },
    {
      label: "Depends on",
      value: String(ws.components.length + ws.decisions.length),
    },
    { label: "Docs", value: String(ws.docs.length) },
  ];
  return (
    <dl className="ws-stats">
      {stats.map((s) => (
        <div key={s.label}>
          <dt>{s.label}</dt>
          <dd>{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DocList({ docs, onOpen }: { docs: string[]; onOpen: (doc: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? docs : docs.slice(0, DOCS_SHOWN);
  return (
    <>
      {shown.map((d, i) => (
        <span key={d}>
          {i > 0 && ", "}
          <button type="button" className="inline-link" onClick={() => onOpen(d)}>
            {d}
          </button>
        </span>
      ))}
      {docs.length > DOCS_SHOWN && (
        <>
          {" "}
          <button type="button" className="text-btn" onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `and ${docs.length - DOCS_SHOWN} more`}
          </button>
        </>
      )}
    </>
  );
}

/** Every task of the feature once: its own and those of its requirements. */
function allTasks(ws: FeatureWorkspace): TrackedTask[] {
  const seen = new Map<string, TrackedTask>();
  for (const t of [...ws.tasks, ...ws.requirements.flatMap((r) => r.tasks)])
    if (!seen.has(t.task.id)) seen.set(t.task.id, t);
  return [...seen.values()];
}

/** The feature's tasks, grouped by the phase or milestone they belong to. */
function TaskGroups({
  ws,
  fi,
  onSource,
}: {
  ws: FeatureWorkspace;
  fi: FindingIndex;
  onSource: (doc: string, line: number) => void;
}) {
  const tasks = allTasks(ws);
  if (tasks.length === 0) return null;
  const groups = new Map<string, TrackedTask[]>();
  for (const t of tasks) {
    const key = t.task.attrs.phase ?? t.milestone?.name ?? "Tasks";
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return (
    <section className="ws-section" aria-labelledby="ws-tasks" data-tour="plan">
      <h2 id="ws-tasks">Tasks</h2>
      <div className="task-groups">
        {[...groups.entries()].map(([name, list]) => {
          const done = list.filter((t) => t.task.status === "done").length;
          return (
            <details
              key={name}
              className="task-group"
              open={
                done < list.length || list.some((t) => fi.byEntity.get(t.task.id)?.some(isAlert))
              }
            >
              <summary>
                <span className="task-group-name">{name}</span>
                <span className="task-group-count">
                  {done} of {list.length} done
                </span>
              </summary>
              <ul className="req-list">
                {list.map(({ task }) => (
                  <li key={task.id} className={`req req-${task.status}`}>
                    <span className="req-check" aria-hidden="true" />
                    <div className="req-body">
                      <p className="req-text">
                        <span className="sr-only">
                          {task.status === "done" ? "Done: " : "Not done: "}
                        </span>
                        {task.name}
                      </p>
                      <VerifyMark findings={fi.byEntity.get(task.id)} onSource={onSource} />
                    </div>
                    <SourceLink anchor={task.sources[0]!.anchor} onOpen={onSource} />
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}

/** What the code says about one requirement or task: its most important finding. */
function VerifyMark({
  findings,
  onSource,
  short = false,
}: {
  findings: Finding[] | undefined;
  onSource: (doc: string, line: number) => void;
  /** Label and evidence link only, the message as a tooltip. */
  short?: boolean;
}) {
  const f = findings?.[0];
  if (!f) return null;
  const alert = isAlert(f) && !short;
  const ev = f.evidence[0];
  const label =
    f.kind === "value-vs-docs"
      ? "Another doc disagrees"
      : f.kind === "value-vs-code" && f.status === "verified"
        ? "Code agrees"
        : VERIFY_LABELS[f.status];
  return (
    <p className={`vmark vmark-${isAlert(f) ? "alert" : f.status}`} title={f.message}>
      <span className="vmark-label">{label}</span>
      {alert ? (
        <span className="vmark-msg"> {f.message}</span>
      ) : (
        ev && (
          <>
            {" "}
            <SourceLink anchor={ev.anchor} onOpen={onSource} title={`Open ${ev.label}`} />
          </>
        )
      )}
    </p>
  );
}

/** Discrepancies about the feature or anything in it, under its title. */
function FeatureAlerts({
  alerts,
  onSource,
  onAll,
}: {
  alerts: Finding[];
  onSource: (doc: string, line: number) => void;
  onAll: () => void;
}) {
  if (alerts.length === 0) return null;
  const shown = alerts.slice(0, 3);
  return (
    <section className="ws-alerts" aria-label="Discrepancies with the code" data-tour="alerts">
      <h2>
        {alerts.length === 1
          ? "1 discrepancy with the code"
          : `${alerts.length} discrepancies with the code`}
      </h2>
      <ul>
        {shown.map((f) => (
          <li key={f.id}>
            {f.message} <SourceLink anchor={f.claim.anchor} onOpen={onSource} />
          </li>
        ))}
      </ul>
      {alerts.length > shown.length && (
        <button type="button" className="text-btn" onClick={onAll}>
          See all {alerts.length} in Checks
        </button>
      )}
    </section>
  );
}

/** Who worked on a feature: its spec, and the code of what it is built from (decision 035). */
function FeaturePeople({
  scan,
  ws,
  codeIx,
}: {
  scan: ScanPayload;
  ws: FeatureWorkspace;
  codeIx: ModelIndex | null;
}) {
  const { files, from } = useMemo(
    () =>
      filesFor(
        scan,
        ws.feature,
        codeIx,
        ws.components.map((c) => c.component),
      ),
    [scan, ws, codeIx],
  );
  return <WhoWorked files={files} from={from} className="rail-group" level={2} />;
}
