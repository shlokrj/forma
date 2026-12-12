/**
 * What changed in the prompt after a click: the lines that are new, and where to look. The first
 * line counts the files, so it changes with every pick and is passed over, unless nothing else
 * changed: then it is the project's name that did.
 */
export function promptChange(before: string, after: string): { at: number; fresh: Set<number> } {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a[0] !== b[0] && a.slice(1).join("\n") === b.slice(1).join("\n"))
    return { at: 0, fresh: new Set([0]) };
  const had = new Set(a);
  const fresh = new Set<number>();
  b.forEach((line, i) => {
    if (i > 0 && line.trim() && !had.has(line)) fresh.add(i);
  });
  let at = 1;
  while (at < b.length - 1 && a[at] === b[at]) at++;
  return { at: fresh.size ? Math.min(...fresh) : at, fresh };
}
