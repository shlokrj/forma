import { useMemo } from "react";
import type { Entity, ScanPayload, SourceAnchor } from "../api";
import { isAlert } from "../checks";
import { swatchFill, type Swatch } from "../kinds";
import { displayName, entityRoute, timeline, type ModelIndex } from "../model";
import type { Route } from "../route";
import { Lines } from "./Lines";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  navigate: (next: Partial<Route>) => void;
}

interface Item {
  key: string;
  text: string;
  meta?: string;
  onOpen: () => void;
}

interface Column {
  id: string;
  title: string;
  note: string;
  swatch: Swatch;
  items: Item[];
  more: number;
  onMore?: () => void;
}

const SHOWN = 4;

/**
 * A finding's message names its own line first ("docs/a.md:12 says …"); the card shows where it
 * is underneath, so the message starts "This line" instead.
 */
export function ownLine(message: string, a: SourceAnchor): string {
  const own = `${a.path}:${a.startLine} `;
  return message.startsWith(own) ? `This line ${message.slice(own.length)}` : message;
}

/** What each column says when it has nothing in it. */
const EMPTY: Record<string, string> = {
  fix: "Nothing disagrees with the code.",
  build: "Nothing is left on the roadmap.",
  missing: "No requirements are left open.",
};

/** What the docs and the code say is left: what to fix, what to build next, what is not built. */
export function NextSteps({ scan, ix, navigate }: Props) {
  const columns = useMemo(() => {
    const open = (e: Entity) => {
      const dest = entityRoute(ix, e);
      if (dest) navigate({ ...dest, doc: null, line: null });
    };
    const at = (a: SourceAnchor) => () => navigate({ doc: a.path, line: a.startLine });
    const short = (p: string) => p.split("/").pop();

    const alerts = scan.verification.findings.filter(isAlert);
    const fix: Column = {
      id: "fix",
      title: "Fix first",
      note: "Where the docs and the code disagree",
      swatch: "coral",
      items: alerts.slice(0, SHOWN).map((f) => ({
        key: f.id,
        text: ownLine(f.message, f.claim.anchor),
        meta: `${short(f.claim.anchor.path)}:${f.claim.anchor.startLine}`,
        onOpen: at(f.claim.anchor),
      })),
      more: Math.max(0, alerts.length - SHOWN),
      onMore: () => navigate({ view: "checks" }),
    };

    const next = timeline(ix).milestones.find((m) =>
      m.tasks.some(({ task }) => task.status !== "done"),
    );
    const left = next?.tasks.filter(({ task }) => task.status !== "done") ?? [];
    const build: Column = {
      id: "build",
      title: "Build next",
      note: next ? `Left in ${displayName(next.milestone)}` : "Nothing left on the roadmap",
      swatch: "mint",
      items: left.slice(0, SHOWN).map(({ task, tracks }) => ({
        key: task.id,
        text: displayName(task),
        meta: tracks[0] ? displayName(tracks[0]) : undefined,
        onOpen: () => open(task),
      })),
      more: Math.max(0, left.length - SHOWN),
      onMore: () => navigate({ view: "timeline" }),
    };

    const todo = ix.model.entities.filter((e) => e.type === "requirement" && e.status !== "done");
    const featureOf = (e: Entity) =>
      ix.model.relations
        .filter((r) => r.source === e.id && r.type === "part_of")
        .map((r) => ix.byId.get(r.target))
        .find((f) => f?.type === "feature");
    const missing: Column = {
      id: "missing",
      title: "Not built yet",
      note: "Requirements the docs leave open",
      swatch: "lilac",
      items: todo.slice(0, SHOWN).map((e) => {
        const f = featureOf(e);
        return {
          key: e.id,
          text: displayName(e),
          meta: f ? displayName(f) : undefined,
          onOpen: () => open(e),
        };
      }),
      more: Math.max(0, todo.length - SHOWN),
      onMore: () => navigate({ view: "ask", q: "Which requirements aren't implemented?" }),
    };
    return [fix, build, missing];
  }, [scan, ix, navigate]);

  if (columns.every((c) => !c.items.length)) return null;
  // Empty columns become one quiet line under the cards instead of cards that say "Nothing here".
  const shown = columns.filter((c) => c.items.length);
  const empty = columns.filter((c) => !c.items.length).map((c) => EMPTY[c.id]);

  return (
    <section className="next reveal" aria-labelledby="next-title">
      <header className="tl-head">
        <h1 id="next-title">What to do next</h1>
      </header>
      <p className="next-lede">
        <Lines
          of={[
            "From the docs, checked against the code.",
            "What to fix, what is next on the roadmap and what is not built yet.",
          ]}
        />
      </p>
      <div className="next-grid">
        {shown.map((c) => (
          <article key={c.id} className="next-card glass reveal">
            <header>
              <span className="next-dot" style={{ background: swatchFill(c.swatch) }} />
              <h3>{c.title}</h3>
              <span className="next-count">{c.items.length + c.more}</span>
            </header>
            <p className="next-note">{c.note}</p>
            {c.items.length > 0 && (
              <ul>
                {c.items.map((it) => (
                  <li key={it.key}>
                    <button type="button" className="next-item" onClick={it.onOpen}>
                      <span>{it.text}</span>
                      {it.meta && <span className="next-meta">{it.meta}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {c.more > 0 && c.onMore && (
              <button type="button" className="next-more" onClick={c.onMore}>
                And {c.more} more
              </button>
            )}
          </article>
        ))}
      </div>
      {empty.length > 0 && <p className="next-empty">{empty.join(" ")}</p>}
    </section>
  );
}
