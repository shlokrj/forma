import { useEffect, useMemo, useRef, useState } from "react";
import { Credit } from "./Credit";
import {
  fetchEarlierDocs,
  fetchQuestions,
  openProject,
  type DocKind,
  type EarlierPayload,
  type ScanPayload,
} from "../api";
import { architectureGraph } from "../archGraph";
import { isAlert } from "../checks";
import {
  ENTITY_LABELS,
  ENTITY_SWATCH,
  KIND_SWATCH,
  SWATCHES,
  kindLabel,
  swatchFill,
  type Swatch,
} from "../kinds";
import { displayName, type ModelIndex } from "../model";
import { IDEA_HASH, type Route, type View } from "../route";
import type { Entity } from "../api";
import { cx } from "./DocMapView";
import { sourceName } from "./TopBar";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  /** Open another folder or GitHub repo. */
  onOpenProject: () => void;
  /** A project was opened from here (the repo at an earlier commit). */
  onOpened: (scan: ScanPayload) => void;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * The project's name for the big heading: a repo without its owner, and hyphens that don't
 * break the line ("surg-" then "f").
 */
const headingName = (scan: ScanPayload, name: string) =>
  (scan.source.type === "github" ? scan.source.repo : name).replace(/-/g, "\u2011");

/** "a, b and c" */
const listing = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** The start page: what the docs describe, drawn small, and the ways to read it. */
export function HomeView({ scan, ix, navigate, onOpenProject, onOpened }: Props) {
  const { name, detail } = sourceName(scan);
  const facts = useMemo(() => projectFacts(scan, ix), [scan, ix]);
  const ways = useMemo(() => waysToRead(scan, facts), [scan, facts]);
  const [active, setActive] = useState<View>(ways[0]!.view);
  const way = ways.find((w) => w.view === active) ?? ways[0]!;
  const [questions, setQuestions] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    fetchQuestions().then(
      (r) => live && setQuestions(r.questions.slice(0, 6)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [scan]);

  const described = listing(
    [
      facts.features && plural(facts.features, "feature"),
      facts.components && plural(facts.components, "component"),
      facts.decisions && plural(facts.decisions, "decision"),
      facts.milestones && plural(facts.milestones, "milestone"),
    ].filter((s): s is string => !!s),
  );

  return (
    <div className="home">
      <section className="home-hero">
        <div className="home-intro">
          <p className="home-source-row">
            <span className="home-source" title={detail}>
              {name}
            </span>
            <button type="button" className="link-btn" onClick={onOpenProject}>
              Open another project
            </button>
            <a className="link-btn" href={IDEA_HASH}>
              Start from an idea
            </a>
          </p>
          <h1>See how {headingName(scan, name)} fits together</h1>
          <p className="home-lede">
            {plural(scan.docs.length, "doc")} describe{scan.docs.length === 1 ? "s" : ""}{" "}
            {described || "this project"}. Forma drew them as maps you can walk through
            {facts.alerts > 0
              ? `, and found ${plural(facts.alerts, "place")} where the docs and the code disagree.`
              : ", and the code agrees with everything it could check."}
          </p>
          <div className="home-actions">
            {facts.tour ? (
              <button
                type="button"
                className="btn btn-ink btn-lg"
                onClick={() => navigate({ view: "architecture", tour: true })}
              >
                Take the tour
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ink btn-lg"
                onClick={() => navigate({ view: "docs" })}
              >
                Open the docs
              </button>
            )}
            <button type="button" className="btn btn-lg" onClick={() => navigate({ view: "ask" })}>
              Ask a question
            </button>
          </div>
          <EarlierDocsNote scan={scan} onOpened={onOpened} />
        </div>
        <MiniMap
          ix={ix}
          scan={scan}
          onOpen={(id) => navigate({ view: "architecture", entity: id })}
          onDocs={() => navigate({ view: "docs" })}
        />
      </section>

      <section className="home-ways reveal" aria-labelledby="home-ways-title">
        <h2 id="home-ways-title">Ways to read it</h2>
        <div className="home-ways-grid">
          <ul className="home-ways-list" role="tablist" aria-orientation="vertical">
            {ways.map((w) => (
              <li key={w.view} role="presentation">
                <button
                  type="button"
                  role="tab"
                  id={`way-${w.view}`}
                  aria-selected={w.view === active}
                  aria-controls="home-way-panel"
                  className="home-way"
                  style={{ "--dot": swatchFill(w.swatch) } as React.CSSProperties}
                  onClick={() => setActive(w.view)}
                  onMouseEnter={() => setActive(w.view)}
                  onFocus={() => setActive(w.view)}
                >
                  {w.label}
                </button>
              </li>
            ))}
          </ul>
          <div
            id="home-way-panel"
            role="tabpanel"
            aria-labelledby={`way-${way.view}`}
            className="home-way-panel"
            style={
              {
                "--light": SWATCHES[way.swatch][0],
                "--deep": SWATCHES[way.swatch][1],
              } as React.CSSProperties
            }
          >
            <div key={way.view} className="home-way-body">
              <h3>{way.title}</h3>
              <p>{way.text}</p>
              <dl className="home-figures">
                {way.figures.map((f) => (
                  <div key={f.label}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
              <button
                type="button"
                className="btn btn-ink"
                onClick={() => navigate({ view: way.view })}
              >
                Open {way.label}
              </button>
            </div>
          </div>
        </div>
      </section>

      {questions.length > 0 && (
        <section className="home-questions reveal" aria-labelledby="home-questions-title">
          <h2 id="home-questions-title">Questions to try</h2>
          <ul>
            {questions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  className="home-question"
                  onClick={() => navigate({ view: "ask", q })}
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="home-foot">
        <span>{detail}</span>
        <Credit />
        <span
          className="home-foot-end"
          title={
            scan.readBy
              ? `${scan.readBy.model} read ${scan.readBy.docs} ${scan.readBy.docs === 1 ? "doc" : "docs"} to find features, components and milestones. Forma’s rules read the rest.`
              : undefined
          }
        >
          {scan.readBy ? `Read by ${scan.readBy.model}, ` : "Last read "}
          {new Date(scan.scannedAt).toLocaleTimeString([], { timeStyle: "short" })}
        </span>
      </footer>
    </div>
  );
}

interface Facts {
  features: number;
  requirements: number;
  components: number;
  decisions: number;
  milestones: number;
  tasks: number;
  tasksDone: number;
  events: number;
  alerts: number;
  confirmed: number;
  links: number;
  /** Whether the architecture has enough in it for a tour. */
  tour: boolean;
}

function projectFacts(scan: ScanPayload, ix: ModelIndex): Facts {
  const count = (...types: string[]) =>
    ix.model.entities.filter((e) => types.includes(e.type)).length;
  const tasks = ix.model.entities.filter((e) => e.type === "task");
  const findings = scan.verification.findings;
  const docIds = new Set(scan.graph.nodes.filter((n) => n.type === "doc").map((n) => n.id));
  const graph = architectureGraph(ix);
  return {
    features: count("feature"),
    requirements: count("requirement"),
    components: count("component", "ui-component"),
    decisions: count("decision"),
    milestones: count("milestone"),
    tasks: tasks.length,
    tasksDone: tasks.filter((t) => t.status === "done").length,
    events: count("event"),
    alerts: findings.filter(isAlert).length,
    confirmed: findings.filter((f) => f.status === "verified").length,
    links: scan.graph.edges.filter((e) => docIds.has(e.target)).length,
    tour: graph.relations.length > 0,
  };
}

interface Way {
  view: View;
  label: string;
  swatch: Swatch;
  title: string;
  text: string;
  figures: { label: string; value: string }[];
}

function waysToRead(scan: ScanPayload, f: Facts): Way[] {
  const ways: Way[] = [
    {
      view: "architecture",
      label: "Architecture",
      swatch: "sky",
      title: "How it is built",
      text: "The parts of the system, what each one uses and the decisions behind them. Click a part to see what a change to it would reach.",
      figures: [
        { label: "Components", value: String(f.components) },
        { label: "Decisions", value: String(f.decisions) },
      ],
    },
    {
      view: "features",
      label: "Features",
      swatch: "apricot",
      title: "What it does",
      text: "Each feature with its requirements, where the code builds them, its design and where it sits on the plan.",
      figures: [
        { label: "Features", value: String(f.features) },
        { label: "Requirements", value: String(f.requirements) },
      ],
    },
    {
      view: "timeline",
      label: "Timeline",
      swatch: "mint",
      title: "Where it is going",
      text: "Milestones from the roadmap with their tasks, then the progress log, newest first.",
      figures: [
        { label: "Milestones", value: String(f.milestones) },
        { label: "Tasks done", value: `${f.tasksDone} of ${f.tasks}` },
      ],
    },
    {
      view: "checks",
      label: "Checks",
      swatch: "coral",
      title: "Where docs and code disagree",
      text: "Values the docs state differently from the code, docs that contradict each other and files they mention that are gone.",
      figures: [
        { label: "To look at", value: String(f.alerts) },
        { label: "Found in code", value: String(f.confirmed) },
      ],
    },
    {
      view: "docs",
      label: "Docs",
      swatch: "lilac",
      title: "Every doc and its links",
      text: "Each Markdown file as a card, sorted by what kind of doc it is, with arrows for the links between them.",
      figures: [
        { label: "Docs", value: String(scan.docs.length) },
        { label: "Links", value: String(f.links) },
      ],
    },
  ];
  // Lead with what this project's docs actually describe.
  const has = (w: Way) =>
    w.view === "architecture"
      ? f.components + f.decisions > 0
      : w.view === "features"
        ? f.features > 0
        : w.view === "timeline"
          ? f.milestones + f.events > 0
          : true;
  return [...ways.filter(has), ...ways.filter((w) => !has(w))];
}

/** Keep names on one line of a small card. */
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The picture keeps one size whatever the project's: one part and its neighbours. */
const SIDE_W = 180;
const SIDE_H = 54;
const MID_W = 208;
const MID_H = 84;
const GAP = 14;

interface Neighbour {
  entity: Entity;
  dashed: boolean;
}

interface Placed extends Neighbour {
  x: number;
  y: number;
}

interface Group {
  dir: "in" | "out";
  label: string;
  labelAt: { x: number; y: number; anchor: "start" | "end" };
  cards: Placed[];
  more: { x: number; y: number; n: number } | null;
}

interface Layout {
  w: number;
  h: number;
  vertical: boolean;
  mid: { x: number; y: number };
  groups: Group[];
}

/**
 * Wide: what uses the part down the left, what it uses down the right. Narrow (a phone): what
 * uses it in rows above, what it uses in rows below, so the cards stay a readable size.
 */
export function layoutFocus(uses: Neighbour[], used: Neighbour[], narrow: boolean): Layout {
  const cut = (items: Neighbour[], max: number) => {
    const shown = items.length > max ? items.slice(0, max - (narrow ? 0 : 1)) : items;
    return { shown, more: items.length - shown.length };
  };
  if (!narrow) {
    const w = 660;
    const h = 440;
    const column = (items: Neighbour[], dir: "in" | "out"): Group => {
      const { shown, more } = cut(items, 5);
      const x = dir === "in" ? 12 : w - 12 - SIDE_W;
      const rows = shown.length + (more ? 1 : 0);
      const top = (h - (rows * SIDE_H + (rows - 1) * (GAP + 2))) / 2;
      const cards = shown.map((n, i) => ({ ...n, x, y: top + i * (SIDE_H + GAP + 2) }));
      return {
        dir,
        label: dir === "in" ? "Uses it" : "It uses",
        labelAt:
          dir === "in"
            ? { x, y: top - 12, anchor: "start" }
            : { x: w - 12, y: top - 12, anchor: "end" },
        cards,
        more: more ? { x, y: top + shown.length * (SIDE_H + GAP + 2), n: more } : null,
      };
    };
    return {
      w,
      h,
      vertical: false,
      mid: { x: (w - MID_W) / 2, y: (h - MID_H) / 2 },
      groups: [column(uses, "in"), column(used, "out")],
    };
  }
  const w = SIDE_W * 2 + GAP + 24;
  let y = 0;
  const row = (items: Neighbour[], dir: "in" | "out"): Group | null => {
    if (!items.length) return null;
    const { shown, more } = cut(items, 2);
    const labelY = y + 14;
    y += 26;
    const left = (w - (shown.length * SIDE_W + (shown.length - 1) * GAP)) / 2;
    const cards = shown.map((n, i) => ({ ...n, x: left + i * (SIDE_W + GAP), y }));
    y += SIDE_H;
    const moreAt = more ? { x: w / 2 - SIDE_W / 2, y: y + 2, n: more } : null;
    if (more) y += 26;
    return {
      dir,
      label: dir === "in" ? "Uses it" : "It uses",
      labelAt: { x: left, y: labelY, anchor: "start" },
      cards,
      more: moreAt,
    };
  };
  const above = row(uses, "in");
  if (above) y += 40;
  const mid = { x: (w - MID_W) / 2, y };
  y += MID_H;
  if (used.length) y += 28;
  const below = row(used, "out");
  return {
    w,
    h: y + 12,
    vertical: true,
    mid,
    groups: [above, below].filter((g): g is Group => g !== null),
  };
}

/** The part with the most connections: where a reader of the architecture would start. */
function hubOf(graph: ReturnType<typeof architectureGraph>): string | null {
  const ins = new Map<string, number>();
  const outs = new Map<string, number>();
  for (const r of graph.relations) {
    outs.set(r.source, (outs.get(r.source) ?? 0) + 1);
    ins.set(r.target, (ins.get(r.target) ?? 0) + 1);
  }
  const ranked = graph.entities
    .filter((e) => ins.has(e.id) || outs.has(e.id))
    .map((e) => {
      const i = ins.get(e.id) ?? 0;
      const o = outs.get(e.id) ?? 0;
      // A part with arrows both ways shows the most of the flow; a component beats a feature
      // or a decision.
      return { e, score: i + o + 2 * Math.min(i, o) + (e.type === "component" ? 0.5 : 0) };
    })
    .sort((a, b) => b.score - a.score);
  return ranked[0]?.e.id ?? null;
}

const NARROW = "(max-width: 640px)";

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof matchMedia !== "undefined" && matchMedia(NARROW).matches,
  );
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const m = matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

/**
 * The architecture at a readable size, however big it is: one part in the middle, what uses it
 * on one side and what it uses on the other. Clicking a neighbour moves to it; clicking the
 * middle opens it in the architecture view.
 */
function MiniMap({
  ix,
  scan,
  onOpen,
  onDocs,
}: {
  ix: ModelIndex;
  scan: ScanPayload;
  onOpen: (id: string) => void;
  onDocs: () => void;
}) {
  const graph = useMemo(() => architectureGraph(ix), [ix]);
  const hub = useMemo(() => hubOf(graph), [graph]);
  const [focusId, setFocusId] = useState<string | null>(hub);
  useEffect(() => setFocusId(hub), [hub]);
  const narrow = useNarrow();

  const focus = focusId ? ix.byId.get(focusId) : undefined;
  const layout = useMemo(() => {
    if (!focus) return null;
    const pick = (dir: "in" | "out") => {
      const seen = new Set<string>();
      const out: Neighbour[] = [];
      for (const r of graph.relations) {
        const mine = dir === "in" ? r.target === focus.id : r.source === focus.id;
        const e = mine ? ix.byId.get(dir === "in" ? r.source : r.target) : undefined;
        if (!e || seen.has(e.id) || e.id === focus.id) continue;
        seen.add(e.id);
        out.push({ entity: e, dashed: r.type !== "depends_on" });
      }
      return out;
    };
    return layoutFocus(pick("in"), pick("out"), narrow);
  }, [focus, graph, ix, narrow]);

  const counts = useMemo(() => {
    const by = (t: string) => ix.model.entities.filter((e) => e.type === t).length;
    return { features: by("feature"), components: by("component") + by("ui-component") };
  }, [ix]);

  const swatches = Object.keys(SWATCHES) as Swatch[];

  const tilt = useRef<HTMLElement>(null);
  const onMove = (e: React.PointerEvent) => {
    const el = tilt.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--ry", `${(x * 6).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${(-y * 6).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${((x + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${((y + 0.5) * 100).toFixed(1)}%`);
  };
  const onLeave = () => {
    tilt.current?.style.setProperty("--rx", "0deg");
    tilt.current?.style.setProperty("--ry", "0deg");
  };

  const card = (e: Entity, x: number, y: number, mid: boolean) => {
    const act = () => (mid ? onOpen(e.id) : setFocusId(e.id));
    return (
      <g
        key={`${mid ? "mid" : "side"}-${e.id}`}
        className={cx("home-map-node", mid && "is-focus")}
        transform={`translate(${x} ${y})`}
        style={{ "--col": mid ? 0 : 1 } as React.CSSProperties}
        role="button"
        tabIndex={0}
        aria-label={
          mid ? `Open ${displayName(e)} in the architecture` : `Move to ${displayName(e)}`
        }
        onClick={act}
        onKeyDown={(ev) => {
          if (ev.key !== "Enter" && ev.key !== " ") return;
          ev.preventDefault();
          act();
        }}
      >
        <g className="home-map-card">
          <rect width={mid ? MID_W : SIDE_W} height={mid ? MID_H : SIDE_H} rx={mid ? 18 : 14} />
          <circle
            cx={mid ? 22 : 18}
            cy={mid ? 26 : 19}
            r={mid ? 6 : 5}
            fill={`url(#sw-${ENTITY_SWATCH[e.type]})`}
          />
          <text className="home-map-kind" x={mid ? 34 : 28} y={mid ? 30 : 23}>
            {ENTITY_LABELS[e.type]}
          </text>
          <text
            className={cx("home-map-name", mid && "is-focus")}
            x={mid ? 16 : 13}
            y={mid ? 60 : 42}
          >
            {clip(displayName(e), mid ? 19 : 21)}
          </text>
        </g>
      </g>
    );
  };

  /** An arrow between a neighbour and the middle card, in the direction the relation runs. */
  const link = (l: Layout, g: Group, n: Placed) => {
    const m = l.mid;
    let a: [number, number];
    let b: [number, number];
    if (l.vertical) {
      a = g.dir === "in" ? [n.x + SIDE_W / 2, n.y + SIDE_H] : [m.x + MID_W / 2, m.y + MID_H];
      b = g.dir === "in" ? [m.x + MID_W / 2, m.y - 4] : [n.x + SIDE_W / 2, n.y - 4];
    } else {
      a = g.dir === "in" ? [n.x + SIDE_W, n.y + SIDE_H / 2] : [m.x + MID_W, m.y + MID_H / 2];
      b = g.dir === "in" ? [m.x - 4, m.y + MID_H / 2] : [n.x - 4, n.y + SIDE_H / 2];
    }
    const d = l.vertical
      ? `M${a[0]},${a[1]} C${a[0]},${(a[1] + b[1]) / 2} ${b[0]},${(a[1] + b[1]) / 2} ${b[0]},${b[1]}`
      : `M${a[0]},${a[1]} C${(a[0] + b[0]) / 2},${a[1]} ${(a[0] + b[0]) / 2},${b[1]} ${b[0]},${b[1]}`;
    return (
      <path
        key={`${g.dir}-${n.entity.id}`}
        className={cx("home-map-line", n.dashed && "is-dashed")}
        d={d}
        pathLength={1}
        markerEnd="url(#home-arrow)"
        style={{ "--col": 1 } as React.CSSProperties}
      />
    );
  };

  return (
    <figure className="home-map" ref={tilt} onPointerMove={onMove} onPointerLeave={onLeave}>
      {focus && layout ? (
        <svg
          key={focus.id}
          className="home-map-svg"
          viewBox={`0 0 ${layout.w} ${layout.h}`}
          role="group"
          aria-label={`${displayName(focus)} and the parts it connects to`}
        >
          <defs>
            {swatches.map((sw) => (
              <radialGradient key={sw} id={`sw-${sw}`} cx="0.28" cy="0.22" r="1.1">
                <stop offset="0" stopColor={SWATCHES[sw][0]} />
                <stop offset="1" stopColor={SWATCHES[sw][1]} />
              </radialGradient>
            ))}
            <marker
              id="home-arrow"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="7"
              markerHeight="7"
              orient="auto"
            >
              <path d="M0,0.5 L7.5,4 L0,7.5 z" fill="rgba(23,23,26,0.45)" />
            </marker>
          </defs>
          {layout.groups.map((g) => g.cards.map((n) => link(layout, g, n)))}
          {card(focus, layout.mid.x, layout.mid.y, true)}
          {layout.groups.map((g) => (
            <g key={g.dir}>
              {g.cards.length > 0 && (
                <text
                  className="home-map-side"
                  x={g.labelAt.x}
                  y={g.labelAt.y}
                  textAnchor={g.labelAt.anchor}
                >
                  {g.label}
                </text>
              )}
              {g.cards.map((n) => card(n.entity, n.x, n.y, false))}
              {g.more && (
                <text
                  className="home-map-more"
                  x={g.more.x + SIDE_W / 2}
                  y={g.more.y + (layout.vertical ? 14 : SIDE_H / 2 + 4)}
                  textAnchor="middle"
                >
                  and {g.more.n} more
                </text>
              )}
            </g>
          ))}
          {layout.groups.every((g) => !g.cards.length) && (
            <text
              className="home-map-more"
              x={layout.w / 2}
              y={layout.mid.y + MID_H + 32}
              textAnchor="middle"
            >
              Not connected to other parts
            </text>
          )}
        </svg>
      ) : (
        <DocKinds scan={scan} onDocs={onDocs} />
      )}
      <figcaption className="home-map-chips">
        {counts.features > 0 ? (
          <span className="home-chip">
            <span className="home-chip-dot" style={{ background: swatchFill("apricot") }} />
            {plural(counts.features, "feature")}
          </span>
        ) : (
          <span />
        )}
        {focus && hub && focus.id !== hub ? (
          <button type="button" className="home-chip home-chip-btn" onClick={() => setFocusId(hub)}>
            Back to {clip(displayName(ix.byId.get(hub)!), 20)}
          </button>
        ) : counts.components > 0 ? (
          <span className="home-chip">
            <span className="home-chip-dot" style={{ background: swatchFill("sky") }} />
            {plural(counts.components, "component")}
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}

/** With no architecture to draw: what the docs are, biggest kinds first, each a readable row. */
function DocKinds({ scan, onDocs }: { scan: ScanPayload; onDocs: () => void }) {
  const kinds = useMemo(() => {
    const by = new Map<DocKind, number>();
    for (const d of scan.docs)
      by.set(d.classification.kind, (by.get(d.classification.kind) ?? 0) + 1);
    return [...by].sort((a, b) => b[1] - a[1]);
  }, [scan]);
  if (!kinds.length) return <p className="home-map-empty">No Markdown docs were found.</p>;
  const shown = kinds.slice(0, 6);
  const top = shown[0]![1];
  const rest = kinds.slice(6).reduce((n, [, c]) => n + c, 0);
  return (
    <div className="home-kinds">
      <p className="home-kinds-title">What the {plural(scan.docs.length, "doc")} are</p>
      <ul>
        {shown.map(([kind, n], i) => (
          <li key={kind} style={{ "--i": i } as React.CSSProperties}>
            <button type="button" className="home-kind" onClick={onDocs}>
              <span
                className="home-kind-dot"
                style={{ background: swatchFill(KIND_SWATCH[kind]) }}
              />
              <span className="home-kind-name">{kindLabel(kind)}</span>
              <span className="home-kind-bar" aria-hidden="true">
                <span
                  style={
                    {
                      width: `${Math.max(3, (n / top) * 100)}%`,
                      "--bar": SWATCHES[KIND_SWATCH[kind]][1],
                    } as React.CSSProperties
                  }
                />
              </span>
              <span className="home-kind-count">{n.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ul>
      {rest > 0 && <p className="home-kinds-more">and {plural(rest, "other doc")}</p>}
    </div>
  );
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/**
 * A GitHub repo whose docs were mostly removed at some point: say so, and offer to read it as it
 * was before. Shown only when that commit had clearly more docs than the repo has now.
 */
function EarlierDocsNote({
  scan,
  onOpened,
}: {
  scan: ScanPayload;
  onOpened: (scan: ScanPayload) => void;
}) {
  const [earlier, setEarlier] = useState<EarlierPayload["earlier"]>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const github = scan.source.type === "github" && !scan.source.pinned;

  useEffect(() => {
    setEarlier(null);
    if (!github) return;
    let live = true;
    fetchEarlierDocs().then(
      (r) => live && setEarlier(r.earlier),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [github, scan.scannedAt]);

  if (!earlier || earlier.docs < scan.docs.length + 5) return null;
  const open = async () => {
    setOpening(true);
    setError(null);
    try {
      onOpened(await openProject(earlier.link));
    } catch (err) {
      setError((err as Error).message);
      setOpening(false);
    }
  };
  return (
    <aside className="home-earlier" aria-label="Docs in the history">
      <p>
        On {day(earlier.date)} this repo had {plural(earlier.docs, "doc")}. Most were removed in{" "}
        <code>{earlier.removedIn.slice(0, 7)}</code>
        {earlier.removedMessage ? ` (“${earlier.removedMessage}”)` : ""}.
      </p>
      <button type="button" className="link-btn" disabled={opening} onClick={() => void open()}>
        {opening ? "Reading…" : `Read the docs from ${day(earlier.date)}`}
      </button>
      {error && <p role="alert">{error}</p>}
    </aside>
  );
}
