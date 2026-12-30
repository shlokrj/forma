import type { ScanPayload } from "../api";
import { NextSteps } from "./NextSteps";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Entity } from "../api";
import { ENTITY_SWATCH, swatchFill } from "../kinds";
import { displayName, entityRoute, timeline, type ModelIndex } from "../model";
import type { Route } from "../route";
import { cx } from "./DocMapView";
import { EntityDetails } from "./EntityDetails";
import { SourceLink } from "./SourceLink";
import { ProgressBar, StatusBadge } from "./StatusBadge";
import { LOG_STOP, timelineTour } from "../timelineTour";
import { TourCard } from "./TourCard";
import { Presence } from "./Presence";
import { withTransition } from "../transition";
import { useMatchCursor, type MatchState, type SearchStep } from "../search";
import { reduceMotion } from "../look";
import { PlayMark } from "./SiteBar";
import { EmptyMark } from "./Icon";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  query: string;
  step: SearchStep;
  onMatchCount: (m: MatchState | null) => void;
}

const TIMELINE_TYPES = new Set(["milestone", "task", "event"]);

export function TimelineView({ scan, ix, route, navigate, query, step, onMatchCount }: Props) {
  const t = useMemo(() => timeline(ix), [ix]);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = route.entity && ix.byId.get(route.entity);
  const selectedEntity = selected && TIMELINE_TYPES.has(selected.type) ? selected : undefined;

  // Milestones grouped by the roadmap doc they come from.
  const roadmaps = useMemo(() => {
    const m = new Map<string, typeof t.milestones>();
    for (const ms of t.milestones) {
      const path = ms.milestone.sources[0]!.anchor.path;
      m.set(path, [...(m.get(path) ?? []), ms]);
    }
    return [...m.entries()];
  }, [t]);

  // Search: tasks by name, progress bullets by text.
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return null;
    const ids: string[] = [];
    for (const ms of t.milestones)
      for (const { task } of ms.tasks) if (task.name.toLowerCase().includes(q)) ids.push(task.id);
    for (const ev of t.events)
      if (ev.event.items.some((i) => i.text.toLowerCase().includes(q))) ids.push(ev.event.id);
    return ids;
  }, [q, t]);
  const matchSet = useMemo(() => (matches ? new Set(matches) : null), [matches]);
  useMatchCursor(matches, step, (id) => navigate({ entity: id }, { replace: true }), onMatchCount);

  // Bring the selected item into view when it was opened from elsewhere.
  useEffect(() => {
    if (!selectedEntity) return;
    const el = rootRef.current?.querySelector(`[data-entity="${CSS.escape(selectedEntity.id)}"]`);
    if (!el) return;
    // Something out of sight comes to the middle; something already in sight stays put.
    const r = el.getBoundingClientRect();
    const inSight = r.top >= 80 && r.bottom <= window.innerHeight - 24;
    const behavior = reduceMotion() ? "auto" : "smooth";
    el.scrollIntoView({ block: inSight ? "nearest" : "center", inline: "nearest", behavior });
    // The details slide in and take room from the track, so look again once they are there.
    const t = setTimeout(
      () => el.scrollIntoView({ block: "nearest", inline: "nearest", behavior }),
      420,
    );
    return () => clearTimeout(t);
  }, [selectedEntity]);

  // A long roadmap scrolls sideways: open it where the work is, with the last done step beside it.
  useEffect(() => {
    rootRef.current?.querySelectorAll<HTMLElement>(".tl-track").forEach((track) => {
      const items = [...track.children] as HTMLElement[];
      const now = items.findIndex((li) => !li.classList.contains("tl-done"));
      // Room for two phases: the last done one and the current; otherwise the current alone.
      const roomy = (items[now]?.offsetWidth ?? 0) * 2 <= track.clientWidth;
      const from = items[roomy ? Math.max(0, now - 1) : now];
      if (now <= 0 || !from || track.scrollWidth <= track.clientWidth) return;
      track.scrollLeft += from.getBoundingClientRect().left - track.getBoundingClientRect().left;
    });
  }, [t]);

  // The tour of the plan: each stop scrolls its milestones or the log into view and lights them.
  const tour = useMemo(() => timelineTour(t), [t]);
  const [stepIx, setStepIx] = useState<number | null>(null);
  useEffect(() => setStepIx(null), [t]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll(".is-tour-focus").forEach((el) => el.classList.remove("is-tour-focus"));
    const step = stepIx === null ? null : tour[stepIx];
    if (!step) return;
    const targets = step.focus.flatMap((f) => [
      ...root.querySelectorAll(`[data-tour="${CSS.escape(f)}"]`),
    ]);
    targets.forEach((el) => el.classList.add("is-tour-focus"));
    targets[0]?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
  }, [stepIx, tour]);
  const touring = stepIx !== null;
  // The button becomes the tour's card and back; its place is kept meanwhile.
  const tourButton = tour.length > 1 && (
    <button
      type="button"
      className={cx("btn btn-ink tl-tour", touring && "is-away")}
      style={{ viewTransitionName: touring ? undefined : "tour" }}
      onClick={() => withTransition(() => setStepIx(0), "tour")}
    >
      <PlayMark />
      Walk me through it
    </button>
  );

  const openSource = (doc: string, line: number) => navigate({ doc, line });
  const select = (id: string) => navigate({ entity: id }, { replace: true });
  const openEntity = (e: Entity) => {
    const dest = entityRoute(ix, e);
    if (dest?.view === "timeline") select(dest.entity);
    else if (dest) navigate(dest);
    else openSource(e.sources[0]!.anchor.path, e.sources[0]!.anchor.startLine);
  };
  const itemClass = (id: string) =>
    cx(
      id === selectedEntity?.id && "is-selected",
      matchSet && (matchSet.has(id) ? "is-match" : "is-dim"),
    );

  if (t.milestones.length === 0 && t.events.length === 0) {
    return (
      <main className="view-empty">
        <EmptyMark name="timeline" />
        <h1>No timeline found yet</h1>
        <p>
          Forma reads milestones from roadmap and plan docs (headings like "v0.2" or "Phase 1" with
          checkboxes under them) and dated entries from progress logs and changelogs (headings like
          "2026-11-20" or "1.2.0").
        </p>
      </main>
    );
  }

  return (
    <div className="split timeline-split">
      <main
        className={cx("tl", stepIx !== null && "is-touring")}
        ref={rootRef}
        aria-label="Timeline"
      >
        <NextSteps scan={scan} ix={ix} navigate={navigate} />
        {roadmaps.map(([path, milestones], ri) => (
          <section key={path} className="tl-section" aria-label={`Roadmap in ${path}`}>
            <header className="tl-head">
              <h1>Roadmap</h1>
              <button
                type="button"
                className="inline-link"
                onClick={() => navigate({ doc: path, line: null })}
              >
                {path}
              </button>
              {ri === 0 && tourButton}
            </header>
            <ol className="tl-track">
              {milestones.map(({ milestone: m, tasks }) => (
                <li
                  key={m.id}
                  className={cx("tl-milestone", `tl-${m.status}`, itemClass(m.id))}
                  data-entity={m.id}
                  data-tour={m.id}
                  style={
                    {
                      "--done": m.progress
                        ? `${(m.progress.done / Math.max(1, m.progress.total)) * 100}%`
                        : "0%",
                    } as React.CSSProperties
                  }
                >
                  <span className="tl-marker" aria-hidden="true" />
                  <button type="button" className="tl-title" onClick={() => select(m.id)}>
                    {displayName(m)}
                  </button>
                  <div className="tl-status">
                    <StatusBadge status={m.status} />
                    <SourceLink anchor={m.sources[0]!.anchor} onOpen={openSource} />
                  </div>
                  {/* Kept when there is no bar, so every milestone's tasks start on one line. */}
                  <div className="tl-progress">
                    {m.progress && (
                      <ProgressBar done={m.progress.done} total={m.progress.total} label="done" />
                    )}
                  </div>
                  <ul className="tl-tasks">
                    {tasks.map(({ task, tracks }) => (
                      <li
                        key={task.id}
                        className={cx("tl-task", `req-${task.status}`, itemClass(task.id))}
                        data-entity={task.id}
                      >
                        <span className="req-check" aria-hidden="true" />
                        <div className="tl-task-body">
                          <button
                            type="button"
                            className="tl-task-name"
                            onClick={() => select(task.id)}
                          >
                            <span className="sr-only">
                              {task.status === "done" ? "Done: " : "Not done: "}
                            </span>
                            {task.name}
                          </button>
                          {tracks.length > 0 && (
                            <span className="req-trace">
                              {tracks.map((e) => (
                                <EntityChip key={e.id} entity={e} onOpen={openEntity} />
                              ))}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        ))}

        {t.events.length > 0 && (
          <section className="tl-section" aria-labelledby="tl-log" data-tour={LOG_STOP}>
            <header className="tl-head">
              <h1 id="tl-log">Progress log</h1>
              <span className="muted">Newest first</span>
              {roadmaps.length === 0 && tourButton}
            </header>
            <ol className="tl-log">
              {t.events.map(({ event, items }) => (
                <li
                  key={event.id}
                  className={cx("tl-entry", itemClass(event.id))}
                  data-entity={event.id}
                >
                  <button type="button" className="tl-date" onClick={() => select(event.id)}>
                    {event.attrs.date ?? event.attrs.version ?? event.name}
                  </button>
                  <ul>
                    {items.map(({ item, mentions }, i) => (
                      <li key={i}>
                        <span>{item.text}</span>{" "}
                        {mentions.map((e) => (
                          <EntityChip key={e.id} entity={e} onOpen={openEntity} />
                        ))}{" "}
                        <SourceLink anchor={item.anchor} onOpen={openSource} />
                      </li>
                    ))}
                    {items.length === 0 && (
                      <li className="muted">
                        No bullet points.{" "}
                        <SourceLink anchor={event.sources[0]!.anchor} onOpen={openSource} />
                      </li>
                    )}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        )}
      </main>

      <Presence>
        {stepIx !== null && tour[stepIx] && (
          <div className="feature-tour" style={{ viewTransitionName: "tour" }}>
            <TourCard
              steps={tour}
              index={stepIx}
              onIndex={setStepIx}
              onClose={() => withTransition(() => setStepIx(null), "tour")}
              onSource={openSource}
              label="Tour of the timeline"
            />
          </div>
        )}
      </Presence>

      <Presence>
        {selectedEntity && (
          <aside className="tl-details" aria-label="Details">
            <EntityDetails
              key={selectedEntity.id}
              ix={ix}
              entity={selectedEntity}
              onEntity={openEntity}
              onSource={openSource}
              onClose={() => navigate({ entity: null }, { replace: true })}
            />
          </aside>
        )}
      </Presence>
    </div>
  );
}

function EntityChip({ entity, onOpen }: { entity: Entity; onOpen: (e: Entity) => void }) {
  return (
    <button type="button" className="chip entity-chip" onClick={() => onOpen(entity)}>
      <span
        className="rail-swatch"
        style={{ background: swatchFill(ENTITY_SWATCH[entity.type]) }}
      />
      {displayName(entity)}
    </button>
  );
}
