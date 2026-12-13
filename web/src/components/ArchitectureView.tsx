import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  useReactFlow,
  type EdgeTypes,
  type FitViewOptions,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Entity, EntityType, RelationType } from "../api";
import { architectureGraph, busiestTop, layoutArchitecture, type ArchNode } from "../archGraph";
import { ENTITY_LABELS, ENTITY_SWATCH, swatchFill } from "../kinds";
import { entityRoute, impact, type ModelIndex } from "../model";
import type { Route } from "../route";
import { ArchEdge } from "./ArchEdge";
import { cx } from "./DocMapView";
import { CloseUpView } from "./CloseUpView";
import { EntityDetails } from "./EntityDetails";
import { EntityNode } from "./EntityNode";
import { TourCard } from "./TourCard";
import { Presence, useSettling } from "./Presence";
import { withTransition } from "../transition";
import { architectureTour } from "../tour";
import { GroupLabel } from "./GroupLabel";
import { useMatchCursor, type MatchState, type SearchStep } from "../search";
import { reduceMotion } from "../look";

const nodeTypes: NodeTypes = { entity: EntityNode, label: GroupLabel };
const edgeTypes: EdgeTypes = { arch: ArchEdge };

const TYPE_ORDER: EntityType[] = ["feature", "component", "ui-component", "decision"];
const RELATION_KEYS: { type: RelationType; label: string }[] = [
  { type: "depends_on", label: "uses" },
  { type: "designed_in", label: "designed in" },
  { type: "decided_by", label: "decided by" },
];

interface Props {
  ix: ModelIndex;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  query: string;
  step: SearchStep;
  onMatchCount: (m: MatchState | null) => void;
}

type Mode = "map" | "close";
/** Kept while the app is open, so going to another view and back keeps it. */
let lastMode: Mode = "map";

/**
 * The first view of the map: all of it if it fits at a size the cards can be read, otherwise
 * its middle at that size, to pan from. Zooming out further is the reader's choice.
 */
/** Past this many arrows, they are drawn faintly until a part is hovered or picked. */
const DENSE = 40;

const OVERVIEW_FIT: FitViewOptions = {
  padding: { top: "112px", right: "48px", bottom: "88px", left: "48px" },
  maxZoom: 1,
  minZoom: 0.7,
};

/**
 * The whole map, or, when it is too wide to read at the smallest overview zoom, its start: the
 * left edge in view, where the arrows begin, instead of a middle cut off on both sides.
 */
function showOverview(
  rf: ReturnType<typeof useReactFlow>,
  pane: HTMLElement | null,
  duration: number,
) {
  const nodes = rf.getNodes();
  if (!pane || !nodes.length) return void rf.fitView({ ...OVERVIEW_FIT, duration });
  const b = rf.getNodesBounds(nodes);
  const zoom = OVERVIEW_FIT.minZoom!;
  const width = pane.clientWidth - 96;
  const height = pane.clientHeight - 200;
  const fitsAcross = Math.min(width / b.width, height / b.height) >= zoom;
  if (fitsAcross) return void rf.fitView({ ...OVERVIEW_FIT, duration });
  // A map taller than the window starts where its left edge is busiest: its corner can be empty.
  const linked = new Set(rf.getEdges().flatMap((e) => [e.source, e.target]));
  const cards = linked.size ? nodes.filter((n) => linked.has(n.id)) : nodes;
  const top =
    b.height * zoom > height
      ? busiestTop(
          cards.map((n) => n.position),
          { x: b.x, width: width / zoom, height: height / zoom },
        )
      : b.y - (height / zoom - b.height) / 2;
  const y = 112 - top * zoom;
  void rf.setViewport({ x: 48 - b.x * zoom, y, zoom }, { duration });
}

export function ArchitectureView({
  ix,
  route,
  navigate,
  query,
  step: searchStep,
  onMatchCount,
}: Props) {
  const rf = useReactFlow();
  const pane = useRef<HTMLElement>(null);
  const graph = useMemo(() => architectureGraph(ix), [ix]);
  const [mode, setModeNow] = useState<Mode>(lastMode);
  const setMode = (m: Mode) => {
    lastMode = m;
    setModeNow(m);
  };
  const [hidden, setHidden] = useState<ReadonlySet<EntityType>>(new Set());
  const [hovered, setHovered] = useState<string | null>(null);
  // Laying out a big map takes a while, so one seen before is kept: showing a kind again is instant.
  const layouts = useMemo(
    () => new Map<string, ReturnType<typeof layoutArchitecture>>(),
    // A new graph starts afresh.
    [graph],
  );
  const layout = useMemo(() => {
    const key = [...hidden].sort().join();
    const known = layouts.get(key) ?? layoutArchitecture(graph, hidden);
    layouts.set(key, known);
    return known;
  }, [graph, hidden, layouts]);
  const settling = useSettling(layout);
  const tour = useMemo(() => architectureTour(graph), [graph]);
  const [stepIx, setStepIx] = useState<number | null>(null);
  const step = stepIx !== null ? (tour[stepIx] ?? null) : null;
  // The overview shows the whole map as it is; later stops light up their part of it.
  const lights = step !== null && step.id !== "overview";
  const tourFocus = useMemo(() => (step && lights ? new Set(step.focus) : null), [step, lights]);
  const tourFlow = useMemo(() => (step && lights ? new Set(step.flow) : null), [step, lights]);

  /** Parts on the map, not counting the headings drawn on it. */
  const parts = layout.nodes.filter((n) => n.type !== "label").length;
  const inGraph = (id: string | null) => !!id && layout.nodes.some((n) => n.id === id);
  const selected = inGraph(route.entity) ? route.entity : null;
  const selectedEntity = selected ? ix.byId.get(selected) : undefined;

  /** Fit the entity and everything its impact reaches, to the right of the inspector. */
  const frame = useCallback(
    (id: string) => {
      const { dependents, dependencies } = impact(ix, id);
      const shown = new Set(layout.nodes.map((n) => n.id));
      const ids = [
        id,
        ...dependents.map((r) => r.entity.id),
        ...dependencies.map((r) => r.entity.id),
      ];
      const narrow = window.matchMedia("(max-width: 760px)").matches;
      void rf.fitView({
        nodes: ids.filter((x) => shown.has(x)).map((x) => ({ id: x })),
        padding: narrow
          ? { top: "136px", right: "24px", bottom: "56%", left: "24px" }
          : { top: "120px", right: "56px", bottom: "96px", left: "400px" },
        maxZoom: 1,
        duration: reduceMotion() ? 0 : 450,
      });
    },
    [ix, layout.nodes, rf],
  );

  // The inspector opens on the left, so always bring the selection and its reach into view.
  // It waits out a double click first, so the second lands on the card and not where it was.
  useEffect(() => {
    if (!selected) return;
    const t = setTimeout(() => frame(selected), 240);
    return () => clearTimeout(t);
  }, [selected, frame]);

  // The overview keeps to the room it has, such as while a doc's panel closes beside it, until
  // the reader moves the map or something is picked.
  const moved = useRef(false);
  const still = !selected && !step;
  useEffect(() => {
    const el = pane.current;
    if (!el || !still) return;
    let width = el.clientWidth;
    const seen = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      if (!moved.current) showOverview(rf, el, 0);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [still, mode, rf]);

  // Each stop of the tour brings its cards into view, beside the tour card.
  useEffect(() => {
    if (!step) return;
    const shown = new Set(layout.nodes.map((n) => n.id));
    const narrow = window.matchMedia("(max-width: 760px)").matches;
    void rf.fitView({
      nodes: step.focus.filter((x) => shown.has(x)).map((x) => ({ id: x })),
      padding: narrow
        ? { top: "136px", right: "24px", bottom: "58%", left: "24px" }
        : { top: "128px", right: "64px", bottom: "96px", left: "420px" },
      maxZoom: 1,
      duration: reduceMotion() ? 0 : 700,
    });
  }, [step, layout.nodes, rf]);

  // Arriving from a "take the tour" link starts it once, then drops the flag from the address.
  useEffect(() => {
    if (!route.tour) return;
    if (tour.length > 1) setStepIx(0);
    navigate({ tour: false, entity: null }, { replace: true });
  }, [route.tour, tour.length, navigate]);

  const endTour = useCallback(() => {
    withTransition(() => setStepIx(null), "tour");
    showOverview(rf, pane.current, reduceMotion() ? 0 : 600);
  }, [rf]);

  // Impact of the hovered or selected entity: what would change with it, and what it relies on.
  // The tour shows its own path instead.
  const focus = step ? null : (hovered ?? selected);
  const reach = useMemo(() => {
    if (!focus) return null;
    const { dependents, dependencies } = impact(ix, focus);
    return {
      affected: new Set(dependents.map((r) => r.entity.id)),
      /** Steps from the focus, so a change can be shown spreading in the order it reaches. */
      step: new Map(dependents.map((r) => [r.entity.id, r.depth])),
      upstream: new Set(dependencies.map((r) => r.entity.id)),
    };
  }, [focus, ix]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return layout.nodes.filter(
      (n): n is Extract<ArchNode, { type: "entity" }> =>
        n.type === "entity" &&
        [n.data.entity.name, ...n.data.entity.aliases].some((s) => s.toLowerCase().includes(q)),
    );
  }, [query, layout.nodes]);
  const matchIds = useMemo(() => (matches ? new Set(matches.map((m) => m.id)) : null), [matches]);
  const matchList = useMemo(() => matches?.map((m) => m.id) ?? null, [matches]);
  useMatchCursor(
    matchList,
    searchStep,
    (id) => navigate({ entity: id }, { replace: true }),
    onMatchCount,
  );

  const select = useCallback(
    (id: string) => {
      setStepIx(null);
      navigate({ entity: id }, { replace: true });
    },
    [navigate],
  );

  // Everything outside the focus dims by one class on the map, so only the few cards and arrows
  // that light up are drawn again: a map of hundreds answers as fast as a small one.
  const focused = tourFocus !== null || reach !== null || matchIds !== null;
  const plain = useMemo(
    () => ({
      nodes: layout.nodes.map((n) =>
        n.type === "label" ? n : ({ ...n, data: { ...n.data, onOpen: select } } as ArchNode),
      ),
      edges: layout.edges.map((e) => ({
        ...e,
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#3A4558" },
      })),
    }),
    [layout, select],
  );

  const nodes = useMemo(
    () =>
      plain.nodes.map((n) => {
        if (n.type === "label") return n;
        if (tourFocus) return tourFocus.has(n.id) ? { ...n, className: "is-near is-tour" } : n;
        const affected = reach?.affected.has(n.id) ?? false;
        const inReach = n.id === focus || affected || (reach?.upstream.has(n.id) ?? false);
        const match = matchIds?.has(n.id) ?? false;
        const near = (reach === null || inReach) && (matchIds === null || match);
        const className = cx(
          focused && near && "is-near",
          n.id === selected && "is-selected",
          affected && "is-lit",
          match && "is-match",
        );
        if (!className) return n;
        return {
          ...n,
          className,
          style: affected
            ? ({ "--step": reach!.step.get(n.id) } as React.CSSProperties)
            : undefined,
        };
      }),
    [plain, reach, focus, focused, matchIds, selected, tourFocus],
  );

  const edges = useMemo(
    () =>
      plain.edges.map((e) => {
        // The tour animates the arrows it follows, in the direction they point.
        if (tourFlow) return tourFlow.has(e.id) ? { ...e, className: "is-flow" } : e;
        if (reach === null) return e;
        // A change travels against the arrow: from the target to whatever points at it.
        const lit =
          reach.affected.has(e.source) && (e.target === focus || reach.affected.has(e.target));
        const upstream =
          reach.upstream.has(e.target) && (e.source === focus || reach.upstream.has(e.source));
        if (!lit && !upstream) return e;
        return {
          ...e,
          // A selected entity shows the change moving; a hovered one only where it goes.
          className: cx(
            lit && "is-lit",
            lit && focus === selected && "is-spread",
            upstream && "is-up",
          ),
          data: { ...e.data!, step: lit ? (reach.step.get(e.source) ?? 1) : undefined },
        };
      }),
    [plain, reach, focus, selected, tourFlow],
  );

  const counts = useMemo(() => {
    const m = new Map<EntityType, number>();
    for (const e of graph.entities) m.set(e.type, (m.get(e.type) ?? 0) + 1);
    return m;
  }, [graph]);

  if (graph.entities.length === 0) {
    return (
      <main className="view-empty">
        <h1>No architecture found yet</h1>
        <p>
          Forma reads components from architecture docs: sections under a "Components" heading and
          the boxes of a Mermaid flowchart, with its arrows as dependencies. Design-system docs add
          UI components, and ADRs add decisions.
        </p>
      </main>
    );
  }

  const openEntity = (e: Entity) => {
    if (inGraph(e.id)) return navigate({ entity: e.id }, { replace: true });
    const dest = entityRoute(ix, e);
    if (dest) navigate(dest);
    else navigate({ doc: e.sources[0]!.anchor.path, line: e.sources[0]!.anchor.startLine });
  };

  /** Into one: a feature on its own page, any other part up close. */
  const goInto = (id: string) => {
    if (ix.byId.get(id)?.type === "feature") return navigate({ view: "features", entity: id });
    setStepIx(null);
    navigate({ entity: id }, { replace: true });
    setMode("close");
  };

  const modeSwitch = (
    <div className="switch mode-switch glass" role="group" aria-label="Show the architecture as">
      {(["map", "close"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => {
            setStepIx(null);
            setMode(m);
          }}
        >
          {m === "map" ? "Map" : "Up close"}
        </button>
      ))}
    </div>
  );

  if (mode === "close") {
    return (
      <main className="canvas closeup-view" aria-label="Architecture, one part up close">
        {modeSwitch}
        <CloseUpView
          ix={ix}
          selected={graph.entities.some((e) => e.id === route.entity) ? route.entity : null}
          query={query}
          onSelect={(id) => navigate({ entity: id })}
          onSource={(doc, line) => navigate({ doc, line })}
          onMap={(id) => {
            setMode("map");
            navigate({ entity: id }, { replace: true });
          }}
          onFeature={(id) => navigate({ view: "features", entity: id })}
        />
      </main>
    );
  }

  return (
    <main
      ref={pane}
      className={cx(
        "canvas",
        layout.edges.length > DENSE && "is-dense",
        settling && "is-settling",
        focused && "has-focus",
        (tourFlow !== null || reach !== null) && "has-flow",
      )}
      aria-label="Architecture"
    >
      {parts > 1 && modeSwitch}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeMouseEnter={(_, n) => n.type !== "label" && setHovered(n.id)}
        onNodeMouseLeave={() => setHovered(null)}
        onNodeDoubleClick={(_, n) => n.type !== "label" && goInto(n.id)}
        zoomOnDoubleClick={false}
        onPaneClick={() => !step && navigate({ entity: null }, { replace: true })}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        fitView
        fitViewOptions={OVERVIEW_FIT}
        onMoveStart={(event) => {
          if (event) moved.current = true;
        }}
        onInit={() => {
          requestAnimationFrame(() =>
            selected ? frame(selected) : showOverview(rf, pane.current, 0),
          );
        }}
        minZoom={0.15}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#d6d6cf" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>

      <Presence>
        {step && stepIx !== null && (
          <div className="inspector is-tour" style={{ viewTransitionName: "tour" }}>
            <TourCard
              steps={tour}
              index={stepIx}
              onIndex={setStepIx}
              onClose={endTour}
              onSource={(doc, line) => navigate({ doc, line })}
            />
          </div>
        )}
      </Presence>
      <Presence>
        {!step && selectedEntity && (
          <div className="inspector">
            <EntityDetails
              key={selectedEntity.id}
              ix={ix}
              entity={selectedEntity}
              onEntity={openEntity}
              onSource={(doc, line) => navigate({ doc, line })}
              onClose={() => navigate({ entity: null }, { replace: true })}
              showImpact
            />
          </div>
        )}
      </Presence>

      <Presence>
        {!step && !selectedEntity && tour.length > 1 && parts > 1 && (
          <button
            type="button"
            className="btn btn-ink tour-start"
            style={{ viewTransitionName: "tour" }}
            onClick={() =>
              withTransition(() => {
                navigate({ entity: null }, { replace: true });
                setStepIx(0);
              }, "tour")
            }
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
            </svg>
            Walk me through it
          </button>
        )}
      </Presence>

      <aside className="legend" aria-label="Entity types and arrows">
        <ul className="legend-kinds">
          {TYPE_ORDER.filter((t) => counts.has(t)).map((type) => {
            const off = hidden.has(type);
            const label = ENTITY_LABELS[type];
            return (
              <li key={type}>
                <button
                  type="button"
                  className="legend-kind"
                  aria-pressed={!off}
                  title={off ? `Show ${label}s` : `Hide ${label}s`}
                  onClick={() =>
                    setHidden((prev) => {
                      const next = new Set(prev);
                      if (next.has(type)) next.delete(type);
                      else next.add(type);
                      return next;
                    })
                  }
                >
                  <span
                    className="legend-swatch"
                    style={{ background: swatchFill(ENTITY_SWATCH[type]) }}
                  />
                  <span className="legend-name">{label}s</span>
                  <span className="legend-count">{counts.get(type)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <ul className="legend-footer legend-lines">
          {RELATION_KEYS.map((k) => (
            <li key={k.type}>
              <svg width="28" height="8" aria-hidden="true">
                <line x1="0" y1="4" x2="28" y2="4" className={`legend-line rel-${k.type}`} />
              </svg>
              {k.label}
            </li>
          ))}
          <li>
            <span className="legend-mark" aria-hidden="true" />
            affected by a change
          </li>
        </ul>
      </aside>
    </main>
  );
}
