import { useSyncExternalStore } from "react";
import type { Entity } from "./api";
import { kindOfEntity } from "./kinds";
import type { ModelIndex } from "./model";
import type { Route, View } from "./route";

/** What the page sends Amro about the screen (decision 030): ids and paths, never text. */
export interface Screen {
  view: View;
  from?: "docs" | "code";
  mode?: "map" | "close";
  entity?: string;
  doc?: string;
  line?: number;
}

/** How a view is showing what it shows, where the route doesn't say: the architecture's side and mode. */
export interface Shown {
  from?: "docs" | "code";
  mode?: "map" | "close";
}

let shown: Shown = {};
const listeners = new Set<() => void>();

/** A view says how it is showing things, so Amro knows. */
export function setShown(next: Shown) {
  if (next.from === shown.from && next.mode === shown.mode) return;
  shown = next;
  for (const tell of listeners) tell();
}

export const useShown = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => shown,
  );

export interface OnScreen {
  screen: Screen;
  /** The thing picked or open: "Core scanner and CLI", "docs/spec.md". */
  subject: string | null;
  /** What kind of thing it is: "CLI", "feature", "doc". */
  kind: string | null;
  /** "Architecture, from the code, up close" */
  place: string;
  /** Questions worth asking about it. */
  suggestions: string[];
}

/** Said after "Looking at", as an idea's places are: "the overview". */
const PLACE: Record<View, string> = {
  overview: "the overview",
  docs: "the docs",
  features: "the features",
  architecture: "the architecture",
  timeline: "the timeline",
  checks: "the checks",
  ask: "this project",
};

const base = (p: string) => p.split("/").pop() ?? p;

/** What is on screen, from the route and how the view shows it. */
export function onScreen(
  route: Route,
  shownNow: Shown,
  ix: ModelIndex,
  codeIx: ModelIndex | null,
): OnScreen {
  const screen: Screen = { view: route.view };
  let place = PLACE[route.view];
  if (route.view === "architecture") {
    const from = route.from ?? shownNow.from ?? "docs";
    screen.from = from;
    screen.mode = shownNow.mode ?? "map";
    place += from === "code" ? ", from the code" : ", from the docs";
    if (screen.mode === "close") place += ", up close";
  }
  let entity: Entity | undefined;
  if (route.entity) {
    entity =
      route.view === "architecture" && screen.from === "code"
        ? codeIx?.byId.get(route.entity)
        : (ix.byId.get(route.entity) ?? codeIx?.byId.get(route.entity));
    if (entity) screen.entity = entity.id;
  }
  if (route.doc) {
    screen.doc = route.doc;
    if (route.line) screen.line = route.line;
  }

  const suggestions: string[] = [];
  let subject: string | null = null;
  let kind: string | null = null;
  if (route.doc) {
    subject = base(route.doc);
    kind = /\.(md|mdx|markdown)$/i.test(route.doc) ? "doc" : "file";
    suggestions.push(
      kind === "doc" ? "Explain this doc in simple terms" : "Explain this file in simple terms",
      route.line ? "What does this part mean?" : "Why does this matter?",
    );
  } else if (entity) {
    subject = entity.name;
    kind = kindOfEntity(entity).label;
    const code = entity.attrs?.origin === "code";
    suggestions.push(
      `Explain ${entity.name} in simple terms`,
      code ? `Where should I start reading ${entity.name}?` : `What uses ${entity.name}?`,
      `What would break if ${entity.name} changed?`,
    );
  } else if (route.view === "overview") {
    suggestions.push("What is this project about?", "Where should I start reading?");
  } else if (route.view === "architecture") {
    suggestions.push("How do the parts fit together?", "Where does it start?");
  } else if (route.view === "features" || route.view === "timeline") {
    suggestions.push("What's left to build?", "What should I build next?");
  } else if (route.view === "checks") {
    suggestions.push("Which of these matter most?", "Where do the docs and code disagree?");
  } else if (route.view === "docs") {
    suggestions.push("Which doc should I read first?", "What's the spec?");
  }
  suggestions.push("What is this project about?");
  return { screen, subject, kind, place, suggestions: [...new Set(suggestions)].slice(0, 4) };
}
