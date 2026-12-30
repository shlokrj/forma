import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  useReactFlow,
  type EdgeTypes,
  type FitViewOptions,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DocKind, ScanPayload } from "../api";
import { layoutGraph, type FlowNode } from "../layout";
import type { Route } from "../route";
import { ArrowMarker } from "./ArrowMarker";
import { DocCard } from "./DocCard";
import { FileChip } from "./FileChip";
import { GroupLabel } from "./GroupLabel";
import { useSettling } from "./Presence";
import { Legend } from "./Legend";
import { LinkEdge } from "./LinkEdge";
import { useMatchCursor, type MatchState, type SearchStep } from "../search";
import { searchDocs } from "../docSearch";
import { reduceMotion } from "../look";

const nodeTypes: NodeTypes = { doc: DocCard, file: FileChip, label: GroupLabel };
const edgeTypes: EdgeTypes = { doc: LinkEdge };

export const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ") || undefined;

interface Props {
  scan: ScanPayload;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  query: string;
  step: SearchStep;
  onMatchCount: (m: MatchState | null) => void;
}

/** Past this many cards, only those in sight are drawn, and the map is resized once, not each frame. */
const HEAVY = 300;

export function DocMapView({ scan, route, navigate, query, step, onMatchCount }: Props) {
  const rf = useReactFlow();
  const selected = route.doc;
  const [hovered, setHovered] = useState<string | null>(null);
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlySet<DocKind>>(new Set());
  const [showFiles, setShowFiles] = useState(false);
  /** Set when a card is clicked, so the camera doesn't jump to it. */
  const clicked = useRef<string | null>(null);

  const layout = useMemo(
    () => layoutGraph(scan.graph, { hiddenKinds, showFiles }),
    [scan, hiddenKinds, showFiles],
  );

  const settling = useSettling(layout);

  /**
   * The first view: the whole map if its cards can be read that way, otherwise its top, where
   * each column's heading and first docs are, at a readable size to scroll down from.
   */
  const firstView = useMemo((): FitViewOptions => {
    const fit = {
      padding: { top: "112px", right: "48px", bottom: "88px", left: "48px" },
      maxZoom: 1,
    } as const;
    // A phone shows a few cards readably; a big screen about sixty.
    const narrow = window.matchMedia("(max-width: 760px)").matches;
    if (layout.nodes.length <= (narrow ? 3 : 60)) return fit;
    // Start where a newcomer would: the README nearest the root that links to the rest, else the
    // top of the map. One that links to nothing sits apart, among the loose docs.
    const linked = new Set(layout.edges.flatMap((e) => [e.source, e.target]));
    const readme = layout.nodes
      .filter((n) => n.type === "doc" && n.data.kind === "readme" && linked.has(n.id))
      .sort((a, b) => {
        const depth = (n: typeof a) => (n.type === "doc" ? n.data.path.split("/").length : 99);
        return depth(a) - depth(b);
      })[0];
    const top = Math.min(...layout.nodes.map((n) => n.position.y));
    const start = readme ? [readme] : layout.nodes.filter((n) => n.position.y < top + 480);
    const nodes = start.map((n) => ({ id: n.id }));
    // On a phone the first card keeps to the left, so what it links to is in sight beside it.
    if (narrow)
      return {
        padding: { ...fit.padding, top: "136px", left: "20px", right: "180px" },
        maxZoom: 0.7,
        nodes,
      };
    return { ...fit, minZoom: 0.6, nodes };
  }, [layout.nodes, layout.edges]);

  const centerOn = useCallback(
    (id: string) => {
      const n = layout.nodes.find((x) => x.id === id);
      if (!n) return;
      rf.setCenter(n.position.x + (n.width ?? 0) / 2, n.position.y + (n.height ?? 0) / 2, {
        zoom: Math.max(rf.getZoom(), 0.9),
        duration: reduceMotion() ? 0 : 450,
      });
    },
    [layout.nodes, rf],
  );

  // Docs opened from the panel, search or a link: bring them into view.
  useEffect(() => {
    if (!selected) return;
    if (clicked.current === selected) {
      clicked.current = null;
      return;
    }
    centerOn(selected);
  }, [selected, centerOn]);

  const focus = hovered ?? selected;
  const neighborhood = useMemo(() => {
    if (!focus) return null;
    const nodes = new Set([focus]);
    const edges = new Set<string>();
    for (const e of layout.edges) {
      if (e.source === focus || e.target === focus) {
        nodes.add(e.source);
        nodes.add(e.target);
        edges.add(e.id);
      }
    }
    return { nodes, edges };
  }, [focus, layout.edges]);

  // Search finds docs by title or path first, then by their headings and text.
  const hits = useMemo(() => {
    if (!query.trim()) return null;
    const shown = new Set(layout.nodes.filter((n) => n.type === "doc").map((n) => n.id));
    return searchDocs(scan.docs, query).filter((h) => shown.has(h.path));
  }, [query, scan.docs, layout.nodes]);
  const matchIds = useMemo(() => (hits ? new Set(hits.map((h) => h.path)) : null), [hits]);

  const matchList = useMemo(() => hits?.map((h) => h.path) ?? null, [hits]);
  useMatchCursor(
    matchList,
    step,
    (id) =>
      navigate(
        { doc: id, line: hits?.find((h) => h.path === id)?.line ?? null },
        { replace: true },
      ),
    onMatchCount,
  );

  const openDoc = useCallback(
    (id: string) => {
      clicked.current = id;
      navigate({ doc: id, line: null }, { replace: true });
    },
    [navigate],
  );

  // What is outside the focus dims by one class on the map, so only what lights up is drawn again.
  const focused = neighborhood !== null || matchIds !== null;
  const plain = useMemo(
    () => ({
      nodes: layout.nodes.map((n) =>
        n.type === "doc" ? ({ ...n, data: { ...n.data, onOpen: openDoc } } as FlowNode) : n,
      ),
      edges: layout.edges.map((e) => ({
        ...e,
        markerEnd: "doc-arrow",
      })),
    }),
    [layout, openDoc],
  );

  const nodes = useMemo(
    () =>
      plain.nodes.map((n) => {
        if (n.type === "label") return n;
        const lit = neighborhood?.nodes.has(n.id) ?? false;
        const match = matchIds?.has(n.id) ?? false;
        const className = cx(
          (lit || (neighborhood === null && match)) && "is-near",
          n.id === selected && "is-selected",
          lit && n.id !== focus && "is-lit",
          match && "is-match",
        );
        return className ? { ...n, className } : n;
      }),
    [plain, neighborhood, matchIds, selected, focus],
  );

  const edges = useMemo(
    () =>
      neighborhood
        ? plain.edges.map((e) => (neighborhood.edges.has(e.id) ? { ...e, className: "is-lit" } : e))
        : plain.edges,
    [plain, neighborhood],
  );

  const counts = useMemo(() => {
    const m = new Map<DocKind, number>();
    for (const d of scan.docs)
      m.set(d.classification.kind, (m.get(d.classification.kind) ?? 0) + 1);
    return m;
  }, [scan]);

  return (
    <main
      className={cx(
        "canvas",
        settling && "is-settling",
        focused && "has-focus",
        neighborhood !== null && "has-flow",
        layout.nodes.length > HEAVY && "is-heavy",
      )}
      aria-label="Doc map"
    >
      <MapArrow id="doc-arrow" />
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeMouseEnter={(_, n) => n.type !== "label" && setHovered(n.id)}
        onNodeMouseLeave={() => setHovered(null)}
        onPaneClick={() => navigate({ doc: null, line: null }, { replace: true })}
        zoomOnDoubleClick={false}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        fitView
        fitViewOptions={firstView}
        onInit={() => {
          if (selected) requestAnimationFrame(() => centerOn(selected));
        }}
        minZoom={0.15}
        maxZoom={2}
        onlyRenderVisibleElements={layout.nodes.length > HEAVY}
        proOptions={{ hideAttribution: true }}
      >
        {/* Literal colors: React Flow sets them as SVG attributes, where CSS variables don't apply. */}
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#d6d6cf" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
      <Legend
        counts={counts}
        hidden={hiddenKinds}
        onToggle={(kind) =>
          setHiddenKinds((prev) => {
            const next = new Set(prev);
            if (next.has(kind)) next.delete(kind);
            else next.add(kind);
            return next;
          })
        }
        showFiles={showFiles}
        onShowFiles={setShowFiles}
        fileCount={scan.graph.nodes.filter((n) => n.type === "file").length}
        brokenCount={scan.brokenLinks.length}
      />
    </main>
  );
}

/** The maps' arrowhead, defined once beside the map: its edges name it by id. */
export function MapArrow({ id }: { id: string }) {
  return (
    <svg className="map-defs" aria-hidden="true" width="0" height="0">
      <defs>
        <ArrowMarker id={id} size={11} />
      </defs>
    </svg>
  );
}
