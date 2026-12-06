import type { ScanPayload } from "../api";

interface Props {
  scan: ScanPayload;
  query: string;
  onQuery: (q: string) => void;
  onSubmitQuery: () => void;
  onRescan: () => void;
  rescanning: boolean;
  matchCount: number | null;
}

function sourceName(scan: ScanPayload): { name: string; detail: string } {
  const s = scan.source;
  if (s.type === "github") {
    const where = [s.ref, s.subpath].filter(Boolean).join(" / ");
    return {
      name: `${s.owner}/${s.repo}`,
      detail: [where, s.commit?.slice(0, 7)].filter(Boolean).join(" at "),
    };
  }
  const parts = s.root.split("/").filter(Boolean);
  return { name: parts[parts.length - 1] ?? s.root, detail: s.root };
}

export function TopBar({
  scan,
  query,
  onQuery,
  onSubmitQuery,
  onRescan,
  rescanning,
  matchCount,
}: Props) {
  const { name, detail } = sourceName(scan);
  const docEdges = scan.graph.edges.filter(
    (e) => scan.graph.nodes.find((n) => n.id === e.target)?.type === "doc",
  ).length;
  return (
    <header className="topbar">
      <span className="wordmark" aria-label="forma">
        forma
      </span>
      <div className="topbar-source" title={detail}>
        <span className="topbar-name">{name}</span>
        <span className="topbar-stats">
          {scan.docs.length} docs, {docEdges} connections
        </span>
      </div>
      <form
        className="topbar-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitQuery();
        }}
      >
        <label htmlFor="search" className="sr-only">
          Find a doc
        </label>
        <input
          id="search"
          type="search"
          placeholder="Find a doc by title or path"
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
      <button type="button" className="btn" onClick={onRescan} disabled={rescanning}>
        {rescanning ? "Rescanning…" : "Rescan"}
      </button>
    </header>
  );
}
