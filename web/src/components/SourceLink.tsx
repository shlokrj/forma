import type { SourceAnchor } from "../api";

/** "spec.md:14", opening the doc at that line. */
export function SourceLink({
  anchor,
  onOpen,
  title,
}: {
  anchor: SourceAnchor;
  onOpen: (path: string, line: number) => void;
  title?: string;
}) {
  const file = anchor.path.split("/").pop() ?? anchor.path;
  return (
    <button
      type="button"
      className="source-link"
      onClick={() => onOpen(anchor.path, anchor.startLine)}
      title={title ?? `Open ${anchor.path} at line ${anchor.startLine}`}
    >
      {file}:{anchor.startLine}
    </button>
  );
}
