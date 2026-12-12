/**
 * What changed in the prompt after a click: the lines that are new, and where to look. The first
 * line only counts the files, so it changes with every pick and is passed over.
 */
export function promptChange(before: string, after: string): { at: number; fresh: Set<number> } {
  const a = before.split("\n");
  const b = after.split("\n");
  const had = new Set(a);
  const fresh = new Set<number>();
  b.forEach((line, i) => {
    if (i > 0 && line.trim() && !had.has(line)) fresh.add(i);
  });
  let at = 1;
  while (at < b.length - 1 && a[at] === b[at]) at++;
  return { at: fresh.size ? Math.min(...fresh) : at, fresh };
}
