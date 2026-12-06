/** Tiny posix path helpers for the browser (no node:path). */

export function normalize(p: string): string {
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (out.length && out[out.length - 1] !== "..") out.pop();
      else out.push("..");
    } else out.push(seg);
  }
  return out.join("/");
}

export const dirname = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

export type ResolvedHref =
  | { kind: "external"; href: string }
  | { kind: "anchor"; fragment: string }
  | { kind: "internal"; targetPath: string | null; fragment: string | null };

/** Resolve a link found in `fromPath` the same way the scanner does. */
export function resolveHref(fromPath: string, href: string): ResolvedHref {
  const hashAt = href.indexOf("#");
  const fragment = hashAt >= 0 ? href.slice(hashAt + 1) || null : null;
  const target = hashAt >= 0 ? href.slice(0, hashAt) : href;
  if (target === "") return { kind: "anchor", fragment: fragment ?? "" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
    return { kind: "external", href };
  }
  let decoded = target.split("?")[0] ?? "";
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw
  }
  const joined = decoded.startsWith("/")
    ? normalize(decoded.slice(1))
    : normalize(`${dirname(fromPath)}/${decoded}`);
  const outside = joined === ".." || joined.startsWith("../");
  return { kind: "internal", targetPath: outside ? null : joined || ".", fragment };
}

const INDEX_FILES = ["README.md", "readme.md", "index.md", "README.mdx", "index.mdx"];

/** Map a resolved repo path to a doc id: the doc itself, or a folder's index doc. */
export function findDoc(targetPath: string, docIds: Set<string>): string | null {
  if (docIds.has(targetPath)) return targetPath;
  const prefix = targetPath === "." ? "" : `${targetPath}/`;
  return INDEX_FILES.map((f) => prefix + f).find((p) => docIds.has(p)) ?? null;
}
