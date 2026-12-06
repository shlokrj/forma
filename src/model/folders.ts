/**
 * Feature folders: one folder per feature, as spec-kit (`specs/085-groups/spec.md`, `plan.md`,
 * `tasks.md`, …) and Kiro (`.kiro/specs/<name>/requirements.md`, `design.md`, `tasks.md`) lay
 * them out. Every doc in the folder is about that one feature.
 */

export interface FeatureFolder {
  /** The folder, e.g. `specs/085-groups`. Docs with the same dir describe the same feature. */
  dir: string;
  /** Feature name from the folder: `085-groups` → "Groups". */
  name: string;
  /** What the doc is to the feature. */
  role: "spec" | "tasks" | "plan" | "other";
}

const FOLDER = /^((?:.*\/)?(?:\.kiro\/specs|specs|features|feature-specs))\/([^/]+)\/(.+)$/i;
const SPEC_FILE = /^(spec|specification|requirements|prd|feature)$/;
const TASKS_FILE = /^(tasks?|todo)$/;
const PLAN_FILE = /^(plan|implementation[-_]plan)$/;

export function featureFolder(path: string): FeatureFolder | null {
  const m = path.match(FOLDER);
  if (!m) return null;
  const [, parent, folder, rest] = m as unknown as [string, string, string, string];
  if (/^_?templates?$/i.test(folder) || isTemplate(rest)) return null;
  const nested = rest.includes("/");
  const stem = rest
    .split("/")
    .pop()!
    .toLowerCase()
    .replace(/\.(md|mdx|markdown)$/, "");
  const role = nested
    ? "other"
    : SPEC_FILE.test(stem)
      ? "spec"
      : TASKS_FILE.test(stem)
        ? "tasks"
        : PLAN_FILE.test(stem)
          ? "plan"
          : "other";
  return { dir: `${parent}/${folder}`, name: folderName(folder), role };
}

/** `085-groups` → "Groups", `user_auth` → "User auth". */
export function folderName(folder: string): string {
  const words = folder
    .replace(/^\d+[-_.\s]*/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  const name = words || folder;
  return name[0]!.toUpperCase() + name.slice(1);
}

const DOC_PREFIX =
  /^(feature spec(ification)?|spec(ification)?|requirements( document)?|prd|product requirements|tasks?|implementation plan|plan|research|data model|quickstart|design( document)?)\s*[:–—-]\s*(.+)$/i;

/** "Feature Specification: Groups" → "Groups". Null when the title has no such prefix. */
export function titleSubject(title: string): string | null {
  const m = title.trim().match(DOC_PREFIX);
  const subject = m?.[m.length - 1]?.trim();
  return subject && !/^\[.*\]$/.test(subject) ? subject : null;
}

/** Templates are not about this project: skip them when building the model. */
export const isTemplate = (path: string) =>
  /(^|\/)templates?\//i.test(path) || /(^|[/_.-])template[-_.]|[-_]template\.mdx?$/i.test(path);
