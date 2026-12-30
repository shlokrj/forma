import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cx } from "./DocMapView";
import { useNarrow } from "../narrow";
import type { ScanPayload } from "../api";
import type { View } from "../route";
import type { MatchState } from "../search";
import { Chevron, Wordmark } from "./SiteBar";
import { Settings } from "./Settings";
import { Tabs } from "./Tabs";
import { VIEW_ICON } from "./Icon";
import { LockMark } from "./PrivateRepos";

interface Props {
  scan: ScanPayload;
  /** The way back to the idea this tab came from, if it came from one. */
  back?: ReactNode;
  /** Starts an idea: the other way into Forma, from a project. */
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
  "overview",
  "docs",
  "features",
  "architecture",
  "timeline",
  "checks",
  "ask",
];

/**
 * The views a project has tabs for. One with no docs is read from its code alone (decision 028):
 * its overview and architecture, without the views that read docs.
 */
export function tabViews(scan: ScanPayload): readonly View[] {
  return scan.docs.length ? TAB_VIEWS : CODE_TAB_VIEWS;
}
const CODE_TAB_VIEWS: readonly View[] = ["overview", "architecture", "ask"];

/** Each view's tab, and what its search box finds. The ask view has its own question box. */
const TABS: {
  view: View;
  label: string;
  /** What the view is for, shown on hover. */
  about: string;
  placeholder: string | null;
}[] = [
  {
    view: "overview",
    label: "Overview",
    about: "The project at a glance, and where to start reading",
    placeholder: null,
  },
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
    label: "Amro",
    about: "Ask Amro about the project, or about what is on your screen",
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
  back = null,
}: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  // On a phone only the glass shows until the box is used, and then it takes the name's place.
  const narrow = useNarrow();
  const hasSearch = TABS.find((t) => t.view === view)?.placeholder != null;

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
  const docEdges = scan.graph.edges.filter(
    (e) => scan.graph.nodes.find((n) => n.id === e.target)?.type === "doc",
  ).length;
  return (
    <header className="topbar">
      <Wordmark />
      <span className="crumb-slash" aria-hidden="true">
        /
      </span>
      <button
        type="button"
        className="topbar-source"
        title={`${detail}. Open another project`}
        onClick={onSwitch}
      >
        <span className="topbar-name">
          {name}
          {scan.source.type === "github" && scan.source.private && (
            <span className="crumb-lock" title="Private: only you see it">
              <LockMark />
            </span>
          )}
          <Chevron />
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
          ) : (
            // The counts come back the way the note came.
            <span key="counts" className="topbar-counts">
              {scan.source.type === "github" && scan.source.pinned ? (
                // An old commit: say which, in place of the connection count, to keep the line short.
                <>
                  commit {scan.source.commit?.slice(0, 7)}, {scan.docs.length}{" "}
                  {scan.docs.length === 1 ? "doc" : "docs"}
                </>
              ) : scan.docs.length === 0 ? (
                <>
                  {scan.codeMap.files.toLocaleString()}{" "}
                  {scan.codeMap.files === 1 ? "file" : "files"}
                  <span className="topbar-links">, no docs</span>
                </>
              ) : (
                <>
                  {scan.docs.length} {scan.docs.length === 1 ? "doc" : "docs"}
                  <span className="topbar-links">
                    , {docEdges} {docEdges === 1 ? "connection" : "connections"}
                  </span>
                </>
              )}
            </span>
          )}
        </span>
      </button>
      <Tabs
        label="Views"
        current={view}
        onPick={onView}
        tabs={TABS.filter((t) => tabViews(scan).includes(t.view)).map((t, i) => ({
          id: t.view,
          label: t.label,
          icon: VIEW_ICON[t.view],
          about: t.about,
          ...(t.view === "features" && { count: featureCount || undefined }),
          ...(t.view === "checks" && {
            count: alertCount || undefined,
            alert: `${alertCount} ${alertCount === 1 ? "discrepancy" : "discrepancies"}`,
          }),
          digit: i + 1,
        }))}
      />
      {!hasSearch ? (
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
              narrow ? " " : (TABS.find((t) => t.view === view)?.placeholder ?? "Search")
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
          {matches !== null && (
            <span className="topbar-steps">
              <button
                type="button"
                onClick={() => onStep(-1)}
                disabled={!matches.total}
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
                disabled={!matches.total}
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
      {/* The same end as every bar: the way back, then settings. */}
      <span className="site-bar-end">
        {back}
        <Settings project={{ name, docs: scan.docs.length, onRescan, rescanning }} />
      </span>
    </header>
  );
}
