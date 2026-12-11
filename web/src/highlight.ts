/** Ranges over every case-insensitive occurrence of `query` in the text under `root`. */
export function rangesOf(root: Node, query: string): Range[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.nodeValue ?? "").toLowerCase();
    for (let i = text.indexOf(q); i !== -1; i = text.indexOf(q, i + q.length)) {
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + q.length);
      ranges.push(r);
    }
  }
  return ranges;
}

/**
 * Marks the words of a search wherever they appear under `root`, as find in a browser does,
 * without touching the page's markup (the CSS Custom Highlight API). Returns how many it marked;
 * where the browser has no highlight API it marks nothing.
 */
export function highlightSearch(name: string, root: Node | null, query: string): number {
  const registry = typeof CSS !== "undefined" ? CSS.highlights : undefined;
  if (!registry || typeof Highlight === "undefined") return 0;
  const ranges = root ? rangesOf(root, query) : [];
  if (ranges.length) registry.set(name, new Highlight(...ranges));
  else registry.delete(name);
  return ranges.length;
}
