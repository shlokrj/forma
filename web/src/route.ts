import type { EntityType } from "./api";

/**
 * App location, kept in the URL hash so links and the back button work. Three places, one inside
 * the other: Forma's home (`#/`), from which you go to an idea (`#/idea`) or to the open project
 * and its views (`#/overview`, `#/docs`, …).
 */

export const VIEWS = [
  "overview",
  "docs",
  "features",
  "architecture",
  "timeline",
  "checks",
  "ask",
] as const;
export type View = (typeof VIEWS)[number];

export const VIEW_LABELS: Record<View, string> = {
  overview: "Overview",
  docs: "Docs",
  features: "Features",
  architecture: "Architecture",
  timeline: "Timeline",
  checks: "Checks",
  ask: "Amro",
};

export interface Route {
  view: View;
  /** Doc open in the side panel. */
  doc: string | null;
  /** Line of that doc to scroll to. */
  line: number | null;
  /** Selected entity in the features, architecture or timeline view, or check group in checks. */
  entity: string | null;
  /** The question asked in the ask view. */
  q: string | null;
  /** Start the architecture tour on arrival. */
  tour: boolean;
  /** Where the architecture is read from: the docs, or the code alone (decision 028). */
  from: "docs" | "code" | null;
}

export const EMPTY_ROUTE: Route = {
  view: "overview",
  doc: null,
  line: null,
  entity: null,
  q: null,
  tour: false,
  from: null,
};

export const HOME_HASH = "#/";
/** What an idea's page shows, beside its prompt; `prompt` is a tab only where there is no room. */
export const IDEA_TABS = ["overview", "questions", "files", "ask", "prompt"] as const;
export type IdeaTab = (typeof IDEA_TABS)[number];

/** Where an idea is. Without its id it names none, and is home, where one is written. */
const IDEA_HASH = "#/idea";
export const ideaHash = (id: string, tab: IdeaTab = "overview") =>
  `${IDEA_HASH}?id=${encodeURIComponent(id)}${tab === "overview" ? "" : `&show=${tab}`}`;

export type Place =
  | { at: "home" }
  | { at: "idea"; id: string; tab: IdeaTab }
  /** An idea someone shared, carried in the link itself (`src/idea/link.ts`). */
  | { at: "shared"; code: string }
  | { at: "project" };

/** Which of the three places a hash is in; null when it names none, as on a first visit. */
export function placeOf(hash: string): Place | null {
  if (hash === "" || hash === "#") return null;
  if (hash === HOME_HASH) return { at: "home" };
  // Home with a word for it, as GitHub sends people back after they sign in (decision 033).
  if (hash.startsWith("#/?")) return { at: "home" };
  const shared = hash.match(/^#\/idea\/shared\?(.*)$/);
  if (shared) return { at: "shared", code: new URLSearchParams(shared[1]).get("d") ?? "" };
  const idea = hash.match(/^#\/idea(?:\?(.*))?$/);
  if (idea) {
    const params = new URLSearchParams(idea[1] ?? "");
    const id = params.get("id");
    if (!id) return { at: "home" };
    const show = params.get("show");
    const tab = IDEA_TABS.find((t) => t === show) ?? "overview";
    return { at: "idea", id, tab };
  }
  return { at: "project" };
}

const isView = (v: string): v is View => (VIEWS as readonly string[]).includes(v);

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, "");
  // Links from phase 1: #doc=path
  const legacy = h.match(/^doc=(.+)$/);
  if (legacy?.[1]) return { ...EMPTY_ROUTE, view: "docs", doc: decodeURIComponent(legacy[1]) };

  const m = h.match(/^\/([a-z]+)(?:\?(.*))?$/);
  if (!m) return { ...EMPTY_ROUTE };
  const view = isView(m[1]!) ? m[1]! : "overview";
  const params = new URLSearchParams(m[2] ?? "");
  const line = Number(params.get("line"));
  return {
    view,
    doc: params.get("doc"),
    line: Number.isInteger(line) && line > 0 ? line : null,
    entity: params.get("entity"),
    q: params.get("q"),
    tour: params.get("tour") === "1",
    from: params.get("from") === "code" ? "code" : params.get("from") === "docs" ? "docs" : null,
  };
}

export function formatHash(route: Route): string {
  const params = new URLSearchParams();
  if (route.from) params.set("from", route.from);
  if (route.tour) params.set("tour", "1");
  if (route.q) params.set("q", route.q);
  if (route.entity) params.set("entity", route.entity);
  if (route.doc) params.set("doc", route.doc);
  if (route.doc && route.line) params.set("line", String(route.line));
  const q = params.toString();
  return `#/${route.view}${q ? `?${q}` : ""}`;
}

/** The view that shows an entity of this type best. Requirements live in their feature. */
export function viewForEntity(type: EntityType): View | null {
  if (type === "feature") return "features";
  if (type === "milestone" || type === "task" || type === "event") return "timeline";
  if (type === "component" || type === "ui-component" || type === "decision") return "architecture";
  return null;
}
