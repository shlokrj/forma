import { setShown } from "../onScreen";
import {
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  ReactFlow,
  useReactFlow,
  type EdgeTypes,
  type FitViewOptions,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Entity, RelationType, ScanPayload } from "../api";
import { toMermaid } from "../mapMermaid";
import {
  ARCH_H,
  ARCH_W,
  architectureGraph,
  busiestTop,
  layoutArchitecture,
  type ArchNode,
} from "../archGraph";
import { KIND_KEY_ORDER, kindOfEntity, swatchFill } from "../kinds";
import { entityRoute, impact, type ModelIndex } from "../model";
import type { Route } from "../route";
import { ArchEdge } from "./ArchEdge";
import { cx, MapArrow } from "./DocMapView";
import { CloseUpView } from "./CloseUpView";
import { EntityDetails } from "./EntityDetails";
import { EntityNode } from "./EntityNode";
import { TourCard } from "./TourCard";
import { Presence, useSettling } from "./Presence";
import { withTransition } from "../transition";
import { architectureTour } from "../tour";
import { counterparts } from "../counterpart";
import { GroupLabel } from "./GroupLabel";
import { useMatchCursor, type MatchState, type SearchStep } from "../search";
import { reduceMotion } from "../look";
import { PlayMark } from "./SiteBar";
import { EmptyMark } from "./Icon";

const nodeTypes: NodeTypes = { entity: EntityNode, label: GroupLabel };
const edgeTypes: EdgeTypes = { arch: ArchEdge };

const RELATION_KEYS: { type: RelationType; label: string }[] = [
  { type: "depends_on", label: "uses" },
  { type: "designed_in", label: "designed in" },
  { type: "decided_by", label: "decided by" },
];
const CODE_RELATION_KEYS: { type: RelationType; label: string }[] = [
  { type: "depends_on", label: "imports or uses" },
];
const groupKey = (e: Entity) => kindOfEntity(e).key;

interface Props {
  /** For links from a copied diagram to the repo on GitHub. */
  scan?: ScanPayload;
  ix: ModelIndex;
  /** The project read from its code alone (decision 028). */
  codeIx: ModelIndex;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  query: string;
  step: SearchStep;
  onMatchCount: (m: MatchState | null) => void;
}

type Mode = "map" | "close";
type From = "docs" | "code";
/** Kept while the app is open, so going to another view and back keeps it. */
let lastMode: Mode = "map";
let lastFrom: From | null = null;

/**
 * The first view of the map: all of it if it fits at a size the cards can be read, otherwise
 * its middle at that size, to pan from. Zooming out further is the reader's choice.
 */
/** The smallest zoom a picked part is shown at: below it, card names can't be read. */
const READABLE = 0.62;

/** Past this many parts in a change's reach, only the picked part's own arrows are lit. */
const WIDE_REACH = 8;

/** Past this many arrows, they are drawn faintly until a part is hovered or picked. */
const DENSE = 40;

const OVERVIEW_FIT: FitViewOptions = {
  padding: { top: "112px", right: "48px", bottom: "88px", left: "48px" },
  maxZoom: 1,
  minZoom: 0.7,
};

/**
 * The room the map's overlays take at its edges. A phone's bar has two rows, the tour button and
 * the switches stack under it, and the legend wraps, so the first view starts below them all.
 */
function overviewEdges() {
  return window.matchMedia("(max-width: 760px)").matches
    ? { top: 232, right: 20, bottom: 184, left: 20 }
    : { top: 112, right: 48, bottom: 88, left: 48 };
}
function overviewFit(): FitViewOptions {
  const e = overviewEdges();
  return {
    ...OVERVIEW_FIT,
    padding: {
      top: `${e.top}px`,
      right: `${e.right}px`,
      bottom: `${e.bottom}px`,
      left: `${e.left}px`,
    },
  };
}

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
  const fit = overviewFit();
  if (!pane || !nodes.length) return void rf.fitView({ ...fit, duration });
  const b = rf.getNodesBounds(nodes);
  const zoom = OVERVIEW_FIT.minZoom!;
  const e = overviewEdges();
  const width = pane.clientWidth - e.left - e.right;
  const height = pane.clientHeight - e.top - e.bottom;
  const fitsAcross = Math.min(width / b.width, height / b.height) >= zoom;
  if (fitsAcross) return void rf.fitView({ ...fit, duration });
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
  const y = e.top - top * zoom;
  void rf.setViewport({ x: e.left - b.x * zoom, y, zoom }, { duration });
}

/**
 * The architecture, read from the docs or from the code (decision 028). Each is its own map: a
 * switch moves between them, and a project whose docs name no parts opens on its code.
 */
export function ArchitectureView(props: Props) {
  const { ix, codeIx, route, navigate } = props;
  const fromDocs = useMemo(() => architectureGraph(ix).entities.length > 0, [ix]);
  const fromCode = codeIx.model.entities.length > 0;
  const from: From = route.from ?? lastFrom ?? (fromDocs || !fromCode ? "docs" : "code");
  const pick = (f: From) => {
    lastFrom = f;
    navigate({ from: f, entity: null, tour: false }, { replace: true });
  };
  const switcher =
    fromCode || from === "code" ? (
      <div className="switch glass" role="group" aria-label="Read the architecture from">
        {(["docs", "code"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={from === f}
            title={f === "docs" ? "What the docs say it is made of" : "What the code is made of"}
            onClick={() => pick(f)}
          >
            {f === "docs" ? "Docs" : "Code"}
          </button>
        ))}
      </div>
    ) : null;
  return (
    <ArchitectureMap
      key={from}
      {...props}
      ix={from === "code" ? codeIx : ix}
      otherIx={from === "code" ? (fromDocs ? ix : null) : fromCode ? codeIx : null}
      onOther={(id) => {
        lastFrom = from === "code" ? "docs" : "code";
        navigate({ from: lastFrom, entity: id, tour: false }, { replace: true });
      }}
      from={from}
      switcher={switcher}
      onCode={fromCode ? () => pick("code") : null}
    />
  );
}

function ArchitectureMap({
  ix,
  route,
  navigate,
  query,
  step: searchStep,
  onMatchCount,
  scan,
  from,
  switcher,
  onCode,
  otherIx,
  onOther,
}: Props & {
  from: From;
  switcher: ReactNode;
  onCode: (() => void) | null;
  /** The other reading of the architecture, to say what a part is called there. */
  otherIx: ModelIndex | null;
  onOther: (id: string) => void;
}) {
  const rf = useReactFlow();
  const pane = useRef<HTMLElement>(null);
  const graph = useMemo(() => architectureGraph(ix), [ix]);
  const [mode, setModeNow] = useState<Mode>(lastMode);
  // Amro is told which side and mode are on screen (decision 030).
  useEffect(() => setShown({ from, mode }), [from, mode]);
  const setMode = (m: Mode) => {
    lastMode = m;
    setModeNow(m);
  };
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [hovered, setHovered] = useState<string | null>(null);
  // Laying out a big map takes a while, so one seen before is kept: showing a kind again is instant.
  const layouts = useMemo(
    () => new Map<string, ReturnType<typeof layoutArchitecture>>(),
    // A new graph starts afresh.
    [graph],
  );
  const layout = useMemo(() => {
    const key = [...hidden].sort().join();
    const known = layouts.get(key) ?? layoutArchitecture(graph, hidden, groupKey);
    layouts.set(key, known);
    return known;
  }, [graph, hidden, layouts]);
  const settling = useSettling(layout);
  const tour = useMemo(() => architectureTour(graph, from), [graph, from]);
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

  /**
   * Bring the entity and the parts it touches directly into view, to the right of the inspector,
   * at a size its cards can be read. When its neighbours are too spread out for that, the entity
   * is centred at a readable size instead of shrinking the map to fit them all.
   */
  const frame = useCallback(
    (id: string) => {
      const el = pane.current;
      const shown = new Map(rf.getNodes().map((n) => [n.id, n]));
      const self = shown.get(id);
      if (!el || !self) return;
      const near = new Set([
        id,
        ...(ix.out.get(id) ?? []).map((r) => r.target),
        ...(ix.in.get(id) ?? []).map((r) => r.source),
      ]);
      const narrow = window.matchMedia("(max-width: 760px)").matches;
      const pad = narrow
        ? { top: 136, right: 24, bottom: el.clientHeight * 0.56, left: 24 }
        : { top: 120, right: 56, bottom: 96, left: 400 };
      const room = {
        w: el.clientWidth - pad.left - pad.right,
        h: el.clientHeight - pad.top - pad.bottom,
      };
      const nodes = [...near].flatMap((x) => (shown.has(x) ? [shown.get(x)!] : []));
      const b = rf.getNodesBounds(nodes);
      const fits = Math.min(1, room.w / b.width, room.h / b.height);
      const duration = reduceMotion() ? 0 : 450;
      if (fits >= READABLE) {
        void rf.fitView({
          nodes: nodes.map((n) => ({ id: n.id })),
          padding: {
            top: `${pad.top}px`,
            right: `${pad.right}px`,
            bottom: `${pad.bottom}px`,
            left: `${pad.left}px`,
          },
          maxZoom: 1,
          duration,
        });
        return;
      }
      const zoom = 0.8;
      const cx = self.position.x + ARCH_W / 2;
      const cy = self.position.y + ARCH_H / 2;
      void rf.setViewport(
        {
          x: pad.left + room.w / 2 - cx * zoom,
          y: pad.top + room.h / 2 - cy * zoom,
          zoom,
        },
        { duration },
      );
    },
    [ix, rf],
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
        markerEnd: "arch-arrow",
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
        // A change travels against the arrow: from the target to whatever points at it. When it
        // reaches much of the map, only the picked part's own arrows light up; the cards further
        // on stay marked, so the map is not one tangle of moving lines.
        const wide = reach.affected.size + reach.upstream.size > WIDE_REACH;
        const lit =
          reach.affected.has(e.source) &&
          (e.target === focus || (!wide && reach.affected.has(e.target)));
        const upstream =
          reach.upstream.has(e.target) &&
          (e.source === focus || (!wide && reach.upstream.has(e.source)));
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

  const kinds = useMemo(() => {
    const m = new Map<string, { kind: ReturnType<typeof kindOfEntity>; count: number }>();
    for (const e of graph.entities) {
      const kind = kindOfEntity(e);
      m.set(kind.key, { kind, count: (m.get(kind.key)?.count ?? 0) + 1 });
    }
    return [...m.values()].sort(
      (a, b) => KIND_KEY_ORDER.indexOf(a.kind.key) - KIND_KEY_ORDER.indexOf(b.kind.key),
    );
  }, [graph]);

  if (graph.entities.length === 0) {
    return (
      <main className="view-empty">
        {switcher && <div className="arch-switches">{switcher}</div>}
        {from === "code" ? (
          <>
            <EmptyMark name="code" />
            <h1>No code found</h1>
            <p>
              Forma reads TypeScript, JavaScript, Python, Go, Rust, Java, Kotlin, Ruby, PHP, C# and
              Swift. This project has no files in those, outside its tests.
            </p>
          </>
        ) : (
          <>
            <EmptyMark name="parts" />
            <h1>The docs name no parts yet</h1>
            <p>
              Forma reads components from architecture docs: sections under a "Components" heading
              and the boxes of a Mermaid flowchart, with its arrows as dependencies. Design-system
              docs add UI components, and ADRs add decisions.
            </p>
            {onCode && (
              <button type="button" className="btn btn-ink" onClick={onCode}>
                Read it from the code
              </button>
            )}
          </>
        )}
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
        <div className="arch-switches">
          {switcher}
          {modeSwitch}
        </div>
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
      <div className="arch-switches">
        {switcher}
        {parts > 1 && modeSwitch}
      </div>
      <MapArrow id="arch-arrow" />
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
        fitViewOptions={overviewFit()}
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
        <Controls showInteractive={false} position="bottom-right">
          <CopyMermaid text={() => toMermaid(graph, scan?.source)} />
        </Controls>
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
              elsewhere={
                otherIx
                  ? {
                      items: counterparts(selectedEntity, otherIx),
                      onPick: (e) => onOther(e.id),
                    }
                  : null
              }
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
            <PlayMark />
            Walk me through it
          </button>
        )}
      </Presence>

      <aside className="legend" aria-label="Kinds of part and arrows">
        <ul className="legend-kinds">
          {kinds.map(({ kind, count }) => {
            const off = hidden.has(kind.key);
            return (
              <li key={kind.key}>
                <button
                  type="button"
                  className="legend-kind"
                  aria-pressed={!off}
                  title={off ? `Show ${kind.plural}` : `Hide ${kind.plural}`}
                  onClick={() =>
                    setHidden((prev) => {
                      const next = new Set(prev);
                      if (next.has(kind.key)) next.delete(kind.key);
                      else next.add(kind.key);
                      return next;
                    })
                  }
                >
                  <span className="legend-swatch" style={{ background: swatchFill(kind.swatch) }} />
                  <span className="legend-name">{kind.label}</span>
                  <span className="legend-count">{count}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <ul className="legend-footer legend-lines">
          {(from === "code" ? CODE_RELATION_KEYS : RELATION_KEYS).map((k) => (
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

/** Copy the map as a Mermaid flowchart, for a README; the icon says it worked, nothing moves. */
function CopyMermaid({ text }: { text: () => string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <ControlButton
      title={done ? "Copied" : "Copy as a Mermaid diagram, for a README"}
      aria-label={done ? "Copied" : "Copy as a Mermaid diagram"}
      onClick={() => {
        void navigator.clipboard?.writeText(text()).then(() => setDone(true));
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        {done ? (
          <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.6" fill="none" />
        ) : (
          <>
            <rect
              x="5"
              y="5"
              width="8"
              height="8"
              rx="2"
              stroke="currentColor"
              strokeWidth="1.4"
              fill="none"
            />
            <path
              d="M3 10.5V4.5A1.5 1.5 0 0 1 4.5 3h6"
              stroke="currentColor"
              strokeWidth="1.4"
              fill="none"
            />
          </>
        )}
      </svg>
    </ControlButton>
  );
}
