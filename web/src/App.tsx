import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchScan, rescan, type DocKind, type ScanPayload } from "./api";
import { DocCard } from "./components/DocCard";
import { clearDocCache, DocPanel } from "./components/DocPanel";
import { FileChip } from "./components/FileChip";
import { GroupLabel } from "./components/GroupLabel";
import { Legend } from "./components/Legend";
import { LinkEdge } from "./components/LinkEdge";
import { TopBar } from "./components/TopBar";
import { layoutGraph, type FlowNode } from "./layout";

const nodeTypes: NodeTypes = { doc: DocCard, file: FileChip, label: GroupLabel };
const edgeTypes: EdgeTypes = { doc: LinkEdge };

const readHash = () => {
  const m = location.hash.match(/^#doc=(.+)$/);
  return m?.[1] ? decodeURIComponent(m[1]) : null;
};

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ") || undefined;

export function App() {
  const [scan, setScan] = useState<ScanPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setScan(await fetchScan());
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <main className="state">
        <h1>Couldn't load the doc map</h1>
        <p>{error}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      </main>
    );
  }
  if (!scan) {
    return (
      <main className="state">
        <p className="muted">Reading docs…</p>
      </main>
    );
  }
  if (scan.docs.length === 0) {
    const where = scan.source.type === "github" ? scan.source.url : scan.source.root;
    return (
      <main className="state">
        <h1>No Markdown files found</h1>
        <p>
          Forma looked in {where} for <code>.md</code>, <code>.mdx</code> and <code>.markdown</code>{" "}
          files, skipping anything listed in <code>.gitignore</code>. Point <code>forma serve</code>{" "}
          at a folder that has docs.
        </p>
      </main>
    );
  }
  return <DocMap scan={scan} onScan={setScan} />;
}

function DocMap({ scan, onScan }: { scan: ScanPayload; onScan: (s: ScanPayload) => void }) {
  const rf = useReactFlow();
  const [selected, setSelected] = useState<string | null>(readHash);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlySet<DocKind>>(new Set());
  const [showFiles, setShowFiles] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [rescanError, setRescanError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setSelected(readHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const layout = useMemo(
    () => layoutGraph(scan.graph, { hiddenKinds, showFiles }),
    [scan, hiddenKinds, showFiles],
  );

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

  const select = useCallback(
    (id: string | null, opts: { center?: boolean } = {}) => {
      const hash = id ? `#doc=${encodeURIComponent(id)}` : " ";
      history.replaceState(null, "", hash === " " ? location.pathname : hash);
      setSelected(id);
      if (id && opts.center) centerOn(id);
    },
    [centerOn],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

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

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return layout.nodes.filter(
      (n): n is Extract<FlowNode, { type: "doc" }> =>
        n.type === "doc" &&
        (n.data.title.toLowerCase().includes(q) || n.data.path.toLowerCase().includes(q)),
    );
  }, [query, layout.nodes]);
  const matchIds = useMemo(() => (matches ? new Set(matches.map((m) => m.id)) : null), [matches]);

  const openDoc = useCallback((id: string) => select(id), [select]);

  const nodes = useMemo(
    () =>
      layout.nodes.map((n) => {
        if (n.type === "label") return n;
        const lit = neighborhood?.nodes.has(n.id) ?? false;
        const dim =
          (neighborhood !== null && !lit) || (matchIds !== null && !matchIds.has(n.id) && !lit);
        return {
          ...n,
          className: cx(
            n.id === selected && "is-selected",
            lit && n.id !== focus && "is-lit",
            dim && "is-dim",
            matchIds?.has(n.id) && "is-match",
          ),
          data: n.type === "doc" ? { ...n.data, onOpen: openDoc } : n.data,
        } as FlowNode;
      }),
    [layout.nodes, neighborhood, matchIds, selected, focus, openDoc],
  );

  const edges = useMemo(
    () =>
      layout.edges.map((e) => {
        const lit = neighborhood?.edges.has(e.id) ?? false;
        return {
          ...e,
          className: cx(lit && "is-lit", neighborhood !== null && !lit && "is-dim"),
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#3A4558" },
        };
      }),
    [layout.edges, neighborhood],
  );

  const counts = useMemo(() => {
    const m = new Map<DocKind, number>();
    for (const d of scan.docs)
      m.set(d.classification.kind, (m.get(d.classification.kind) ?? 0) + 1);
    return m;
  }, [scan]);

  const doRescan = async () => {
    setRescanning(true);
    setRescanError(null);
    try {
      const next = await rescan();
      clearDocCache();
      onScan(next);
    } catch (err) {
      setRescanError((err as Error).message);
    } finally {
      setRescanning(false);
    }
  };

  return (
    <div className={cx("app", selected && "has-panel")}>
      <TopBar
        scan={scan}
        query={query}
        onQuery={setQuery}
        onSubmitQuery={() => {
          const first = matches?.[0];
          if (first) select(first.id, { center: true });
        }}
        onRescan={() => void doRescan()}
        rescanning={rescanning}
        matchCount={matches ? matches.length : null}
      />
      {rescanError && (
        <p className="banner" role="alert">
          Rescan failed. {rescanError}
        </p>
      )}
      <div className="workspace">
        <main className="canvas" aria-label="Doc map">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodeMouseEnter={(_, n) => n.type !== "label" && setHovered(n.id)}
            onNodeMouseLeave={() => setHovered(null)}
            onPaneClick={() => select(null)}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            fitView
            fitViewOptions={{
              padding: { top: "40px", right: "48px", bottom: "88px", left: "48px" },
              maxZoom: 1,
            }}
            onInit={() => {
              // Opened from a link like #doc=docs/spec.md: start on that doc.
              const initial = readHash();
              if (initial) requestAnimationFrame(() => centerOn(initial));
            }}
            minZoom={0.15}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
          >
            {/* Literal colors: React Flow sets them as SVG attributes, where CSS variables don't apply. */}
            <Background id="minor" variant={BackgroundVariant.Lines} gap={24} color="#e1e6ed" />
            <Background id="major" variant={BackgroundVariant.Lines} gap={120} color="#d2d9e3" />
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
        {selected && (
          <DocPanel
            scan={scan}
            docId={selected}
            onNavigate={(id) => select(id, { center: true })}
            onClose={() => select(null)}
          />
        )}
      </div>
    </div>
  );
}
