import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cx } from "./DocMapView";
import { useNarrow } from "../narrow";
import type { ScanPayload } from "../api";
import type { View } from "../route";
import type { MatchState } from "../search";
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
  /** Move to the next match (1) or the previous one (-1). */
  onStep: (dir: 1 | -1) => void;
  onRescan: () => void;
  /** Open the "open a project" dialog. */
  onSwitch: () => void;
  rescanning: boolean;
  matches: MatchState | null;
  /** "Updated: docs/spec.md changed", shortly after the server scanned again on its own. */
  liveNote: string | null;
  /** The note is about work still going on (a model reading the docs). */
  liveWorking?: boolean;
  /** The note is something to know about (only part of the docs were read). */
  liveWarn?: boolean;
  liveTitle?: string | undefined;
  /** How much of the docs a model has read, 0–1, while it reads. */
  progress?: number | null;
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
  const folder = parts[parts.length - 1] ?? s.root;
  // A folder unpacked from a GitHub download is named "repo-<commit>": the repo is its name.
  return { name: folder.replace(/^(.+)-[0-9a-f]{40}$/, "$1"), detail: s.root };
}

/** The views in the order of their tabs, which is also the order of the number keys. */
export const TAB_VIEWS: readonly View[] = [
  "docs",
  "features",
  "architecture",
  "timeline",
  "checks",
  "ask",
];

/** Each view's tab, and what its search box finds. The ask view has its own question box. */
const TABS: {
  view: Exclude<View, "home">;
  label: string;
  /** What the view is for, shown on hover. */
  about: string;
  placeholder: string | null;
}[] = [
  {
    view: "docs",
    label: "Docs",
    about: "Every doc, and which link to which",
    placeholder: "Find in the docs",
  },
  {
    view: "features",
    label: "Features",
    about: "What the product does, with its requirements and the code behind them",
    placeholder: "Find a feature",
  },
  {
    view: "architecture",
    label: "Architecture",
    about: "The parts of the system and what uses what",
    placeholder: "Find a component",
  },
  {
    view: "timeline",
    label: "Timeline",
    about: "What to do next, the roadmap and the progress log",
    placeholder: "Find a task or note",
  },
  {
    view: "checks",
    label: "Checks",
    about: "Where the docs and the code disagree",
    placeholder: "Find a check",
  },
  {
    view: "ask",
    label: "Ask",
    about: "Ask about the project in your own words",
    placeholder: null,
  },
];

export function TopBar({
  scan,
  view,
  onView,
  featureCount,
  alertCount,
  query,
  onQuery,
  onStep,
  onRescan,
  onSwitch,
  rescanning,
  matches,
  liveNote,
  liveWorking = false,
  liveWarn = false,
  liveTitle,
  progress = null,
}: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  // On a phone the box is too narrow for "Find a task or note"; it says "Search".
  const narrow = useNarrow();
  const hasSearch = view !== "home" && TABS.find((t) => t.view === view)?.placeholder != null;

  // Find conventions: / or Cmd/Ctrl+F puts the cursor in the search box (a second Cmd+F, from
  // inside it, is the browser's own find), and Cmd/Ctrl+G or Shift+Cmd/Ctrl+G steps through.
  useEffect(() => {
    if (!hasSearch) return;
    const onKey = (e: KeyboardEvent) => {
      const input = searchRef.current;
      if (!input) return;
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;
      if (document.querySelector("dialog[open]")) return;
      if (
        (e.key === "/" && !typing && !mod) ||
        (mod && e.key.toLowerCase() === "f" && e.target !== input)
      ) {
        e.preventDefault();
        input.focus();
        input.select();
      } else if (mod && e.key.toLowerCase() === "g" && input.value.trim()) {
        e.preventDefault();
        onStep(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasSearch, onStep]);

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
  // On a phone the tabs scroll sideways: keep the current one in sight.
  useEffect(() => {
    const bar = nav.current;
    const el = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !el || bar.scrollWidth <= bar.clientWidth) return;
    const left = el.offsetLeft - 16;
    const right = el.offsetLeft + el.offsetWidth + 16 - bar.clientWidth;
    if (bar.scrollLeft > left) bar.scrollTo({ left, behavior: "smooth" });
    else if (bar.scrollLeft < right) bar.scrollTo({ left: right, behavior: "smooth" });
  }, [view]);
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
        <span className="wordmark-text">forma</span>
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
        <span className="topbar-stats" title={liveNote ? liveTitle : undefined}>
          {liveNote ? (
            // Notes take the place of the counts, so the bar never changes size for them.
            <span
              key={liveWorking ? "working" : liveNote}
              className={cx("topbar-note", liveWorking && "is-working", liveWarn && "is-partial")}
            >
              {liveNote}
            </span>
          ) : scan.source.type === "github" && scan.source.pinned ? (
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
            aria-keyshortcuts={String(TABS.indexOf(t) + 1)}
            title={`${t.about} (${TABS.indexOf(t) + 1})`}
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
            onStep(1);
          }}
        >
          <label htmlFor="search" className="sr-only">
            {TABS.find((t) => t.view === view)?.placeholder ?? "Search"}
          </label>
          <input
            id="search"
            ref={searchRef}
            type="search"
            placeholder={
              narrow ? "Search" : (TABS.find((t) => t.view === view)?.placeholder ?? "Search")
            }
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              // Shift+Enter goes back, as in a browser's find.
              if (e.key === "Enter" && e.shiftKey) {
                e.preventDefault();
                onStep(-1);
              } else if (e.key === "Escape") {
                // First Escape clears the search, the next leaves the box.
                if (query) onQuery("");
                else e.currentTarget.blur();
                e.preventDefault();
              }
            }}
            autoComplete="off"
            enterKeyHint="search"
            title="Search this view (/)"
          />
          {matches !== null && (
            <span className="topbar-matches" aria-live="polite">
              {matches.total === 0
                ? "No matches"
                : matches.current === null
                  ? `${matches.total} found`
                  : `${matches.current + 1} of ${matches.total}`}
            </span>
          )}
          {matches !== null && matches.total > 0 && (
            <span className="topbar-steps">
              <button
                type="button"
                onClick={() => onStep(-1)}
                aria-label="Previous match"
                title="Previous match (Shift+Enter)"
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path
                    d="M4 10l4-4 4 4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => onStep(1)}
                aria-label="Next match"
                title="Next match (Enter)"
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path
                    d="M4 6l4 4 4-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </span>
          )}
        </form>
      )}
      <span className="sr-only" role="status">
        {liveNote}
      </span>
      {progress !== null && (
        <span
          className="topbar-progress"
          style={{ "--read": progress } as CSSProperties}
          title={liveTitle}
          aria-hidden="true"
        />
      )}
      <button
        type="button"
        className="btn topbar-open"
        onClick={onSwitch}
        title="Open another project"
      >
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
