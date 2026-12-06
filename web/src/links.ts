import type { SourceInfo } from "./api";

/** Link that opens a local doc at a line in VS Code. */
export function editorUrl(root: string, docPath: string, line = 1): string {
  const abs = `${root.replace(/\/$/, "")}/${docPath}`;
  return `vscode://file${encodeURI(abs.startsWith("/") ? abs : `/${abs}`)}:${line}`;
}

/** Link to a doc (and optional line range) on GitHub, pinned to the scanned commit. */
export function githubUrl(
  source: Extract<SourceInfo, { type: "github" }>,
  docPath: string,
  lines?: { start: number; end?: number },
): string {
  const rev = source.commit ?? source.ref ?? "HEAD";
  const full = source.subpath ? `${source.subpath}/${docPath}` : docPath;
  const encoded = full.split("/").map(encodeURIComponent).join("/");
  let hash = "";
  if (lines)
    hash =
      lines.end && lines.end !== lines.start
        ? `#L${lines.start}-L${lines.end}`
        : `#L${lines.start}`;
  return `${source.url}/blob/${rev}/${encoded}${hash}`;
}

/** Where a doc can be opened, for the current source. */
export function sourceLink(
  source: SourceInfo,
  root: string,
  docPath: string,
  line?: number,
): { href: string; label: string } {
  if (source.type === "github") {
    return {
      href: githubUrl(source, docPath, line ? { start: line } : undefined),
      label: "View on GitHub",
    };
  }
  return { href: editorUrl(root, docPath, line), label: "Open in VS Code" };
}
