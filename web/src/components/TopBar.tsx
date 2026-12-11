import { useLayoutEffect, useRef, useState } from "react";
import type { ScanPayload } from "../api";
import type { View } from "../route";
import { LogoMark } from "./Logo";

interface Props {
  scan: ScanPayload;
  view: View;
  onView: (view: View) => void;
  featureCount: number;
  /** Discrepancies between docs and code, or between docs. */
  alertCount: number;
  query: string;
  onQuery: (q: string) => void;
  onSubmitQuery: () => void;
  onRescan: () => void;
  /** Open the "open a project" dialog. */
  onSwitch: () => void;
  rescanning: boolean;
  matchCount: number | null;
  /** "Updated: docs/spec.md changed", shortly after the server scanned again on its own. */
  liveNote: string | null;
}

export function sourceName(scan: ScanPayload): { name: string; detail: string } {
  const s = scan.source;
  if (s.type === "github") {
    const where = [s.ref, s.subpath].filter(Boolean).join(" / ");
    const at = s.commit?.slice(0, 7);
    return {
      name: `${s.owner}/${s.repo}`,
      detail: s.pinned
        ? [`commit ${at}`, s.subpath].filter(Boolean).join(" / ")
        : [where, at].filter(Boolean).join(" at "),
    };
  }
  const parts = s.root.split("/").filter(Boolean);
  return { name: parts[parts.length - 1] ?? s.root, detail: s.root };
}

/** Each view's tab, and what its search box finds. The ask view has its own question box. */
const TABS: { view: Exclude<View, "home">; label: string; placeholder: string | null }[] = [
  { view: "docs", label: "Docs", placeholder: "Find a doc by title or path" },
  { view: "features", label: "Features", placeholder: "Find a feature" },
  { view: "architecture", label: "Architecture", placeholder: "Find a component or decision" },
  { view: "timeline", label: "Timeline", placeholder: "Find a task or progress note" },
  { view: "checks", label: "Checks", placeholder: "Find a check by doc or text" },
  { view: "ask", label: "Ask", placeholder: null },
];

export function TopBar({
  scan,
  view,
  onView,
  featureCount,
  alertCount,
  query,
  onQuery,
  onSubmitQuery,
  onRescan,
  onSwitch,
  rescanning,
  matchCount,
  liveNote,
}: Props) {
  const { name, detail } = sourceName(scan);
  // The current tab's pill slides from tab to tab.
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
      setPill(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [view, featureCount, alertCount]);
  const docEdges = scan.graph.edges.filter(
    (e) => scan.graph.nodes.find((n) => n.id === e.target)?.type === "doc",
  ).length;
  return (
    <header className="topbar">
      <button
        type="button"
        className="wordmark"
        aria-label="forma, home"
        aria-current={view === "home" ? "page" : undefined}
        onClick={() => onView("home")}
      >
        <LogoMark />
        forma
      </button>
      <button
        type="button"
        className="topbar-source"
        title={`${detail}. Open another project`}
        onClick={onSwitch}
      >
        <span className="topbar-name">
          {name}
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path
              d="M3 4.5l3 3 3-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="topbar-stats">
          {scan.source.type === "github" && scan.source.pinned ? (
            // An old commit: say which, in place of the connection count, to keep the line short.
            <>
              commit {scan.source.commit?.slice(0, 7)}, {scan.docs.length}{" "}
              {scan.docs.length === 1 ? "doc" : "docs"}
            </>
          ) : (
            <>
              {scan.docs.length} {scan.docs.length === 1 ? "doc" : "docs"}, {docEdges}{" "}
              {docEdges === 1 ? "connection" : "connections"}
            </>
          )}
        </span>
      </button>
      <nav className="tabs" aria-label="Views" ref={nav}>
        {pill && (
          <span
            className="tab-pill"
            aria-hidden="true"
            style={{ width: pill.w, transform: `translateX(${pill.x}px)` }}
          />
        )}
        {TABS.map((t) => (
          <button
            key={t.view}
            type="button"
            className="tab"
            aria-current={t.view === view ? "page" : undefined}
            onClick={() => onView(t.view)}
          >
            {t.label}
            {t.view === "features" && featureCount > 0 && (
              <span className="tab-count">{featureCount}</span>
            )}
            {t.view === "checks" && alertCount > 0 && (
              <span
                className="tab-count is-alert"
                aria-label={`${alertCount} ${alertCount === 1 ? "discrepancy" : "discrepancies"}`}
              >
                {alertCount}
              </span>
            )}
          </button>
        ))}
      </nav>
      {view === "home" || TABS.find((t) => t.view === view)?.placeholder === null ? (
        <span className="topbar-search" aria-hidden="true" />
      ) : (
        <form
          className="topbar-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitQuery();
          }}
        >
          <label htmlFor="search" className="sr-only">
            {TABS.find((t) => t.view === view)?.placeholder ?? "Search"}
          </label>
          <input
            id="search"
            type="search"
            placeholder={TABS.find((t) => t.view === view)?.placeholder ?? "Search"}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            autoComplete="off"
          />
          {matchCount !== null && (
            <span className="topbar-matches" aria-live="polite">
              {matchCount === 0 ? "No matches" : `${matchCount} found`}
            </span>
          )}
        </form>
      )}
      <span className="topbar-live is-fresh" role="status">
        {liveNote}
      </span>
      <button type="button" className="btn topbar-open" onClick={onSwitch}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M8 7v4M6 9h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <span>Open project</span>
      </button>
      <button
        type="button"
        className={rescanning ? "btn icon-btn topbar-rescan is-busy" : "btn icon-btn topbar-rescan"}
        onClick={onRescan}
        disabled={rescanning}
        aria-label={rescanning ? "Reading the project again" : "Read the project again"}
        title="Read the project again. Forma also does this on its own when files change."
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </header>
  );
}
