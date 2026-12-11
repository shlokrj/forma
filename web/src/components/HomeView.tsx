import { useEffect, useMemo, useRef, useState } from "react";
import { fetchQuestions, type ScanPayload } from "../api";
import { ARCH_H, ARCH_W, architectureGraph, layoutArchitecture } from "../archGraph";
import { isAlert } from "../checks";
import { ENTITY_LABELS, ENTITY_SWATCH, SWATCHES, swatchFill, type Swatch } from "../kinds";
import { displayName, type ModelIndex } from "../model";
import type { Route, View } from "../route";
import { cx } from "./DocMapView";
import { NextSteps } from "./NextSteps";
import { StackStory } from "./StackStory";
import { sourceName } from "./TopBar";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "a, b and c" */
const listing = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** The start page: what the docs describe, drawn small, and the ways to read it. */
export function HomeView({ scan, ix, navigate }: Props) {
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
          <p className="home-source" title={detail}>
            {name}
          </p>
          <h1>See how {name} fits together</h1>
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
        </div>
        <MiniMap ix={ix} onOpen={(id) => navigate({ view: "architecture", entity: id })} />
      </section>

      <StackStory
        ix={ix}
        name={name}
        onOpen={(id) => navigate({ view: "architecture", entity: id })}
        onTour={() => navigate({ view: "architecture", tour: true })}
      />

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

      <NextSteps scan={scan} ix={ix} navigate={navigate} />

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
        <span>
          Last read {new Date(scan.scannedAt).toLocaleTimeString([], { timeStyle: "short" })}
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

const MAX_NODES = 14;

/** The architecture drawn small on a pastel chip: the project at a glance. */
function MiniMap({ ix, onOpen }: { ix: ModelIndex; onOpen: (id: string) => void }) {
  const drawing = useMemo(() => {
    const graph = architectureGraph(ix);
    const { nodes, edges } = layoutArchitecture(graph);
    const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
    const placed = nodes.filter(
      (n): n is Extract<(typeof nodes)[number], { type: "entity" }> =>
        n.type === "entity" && connected.has(n.id),
    );
    if (!placed.length) return null;
    // Big projects: keep the leftmost columns, which is where the reading starts.
    const xs = [...new Set(placed.map((n) => n.position.x))].sort((a, b) => a - b);
    const shown = placed
      .slice()
      .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
      .slice(0, MAX_NODES);
    const ids = new Set(shown.map((n) => n.id));
    const minX = Math.min(...shown.map((n) => n.position.x));
    const minY = Math.min(...shown.map((n) => n.position.y));
    const w = Math.max(...shown.map((n) => n.position.x)) - minX + ARCH_W;
    const h = Math.max(...shown.map((n) => n.position.y)) - minY + ARCH_H;
    const at = new Map(
      shown.map((n) => [
        n.id,
        { x: n.position.x - minX, y: n.position.y - minY, col: xs.indexOf(n.position.x) },
      ]),
    );
    const lines = edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map((e) => {
        const a = at.get(e.source)!;
        const b = at.get(e.target)!;
        const x1 = a.x + ARCH_W;
        const y1 = a.y + ARCH_H / 2;
        const x2 = b.x - 6;
        const y2 = b.y + ARCH_H / 2;
        const mid = (x1 + x2) / 2;
        return {
          id: e.id,
          d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`,
          col: a.col,
          dashed: e.data?.relation.type !== "depends_on",
        };
      });
    return {
      w,
      h,
      nodes: shown.map((n) => ({ entity: n.data.entity, ...at.get(n.id)! })),
      lines,
      hidden: placed.length - shown.length,
    };
  }, [ix]);

  const counts = useMemo(() => {
    const by = (t: string) => ix.model.entities.filter((e) => e.type === t).length;
    return { features: by("feature"), components: by("component") + by("ui-component") };
  }, [ix]);

  const swatches = Object.keys(SWATCHES) as Swatch[];
  const pad = 28;

  const tilt = useRef<HTMLElement>(null);
  const onMove = (e: React.PointerEvent) => {
    const el = tilt.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--ry", `${(x * 8).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${(-y * 8).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${((x + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${((y + 0.5) * 100).toFixed(1)}%`);
  };
  const onLeave = () => {
    tilt.current?.style.setProperty("--rx", "0deg");
    tilt.current?.style.setProperty("--ry", "0deg");
  };

  return (
    <figure className="home-map" ref={tilt} onPointerMove={onMove} onPointerLeave={onLeave}>
      {drawing ? (
        <svg
          className="home-map-svg"
          viewBox={`${-pad} ${-pad} ${drawing.w + pad * 2} ${drawing.h + pad * 2}`}
          role="img"
          aria-label={`Architecture: ${drawing.nodes.map((n) => displayName(n.entity)).join(", ")}`}
        >
          <defs>
            {swatches.map((s) => (
              <radialGradient key={s} id={`sw-${s}`} cx="0.28" cy="0.22" r="1.1">
                <stop offset="0" stopColor={SWATCHES[s][0]} />
                <stop offset="1" stopColor={SWATCHES[s][1]} />
              </radialGradient>
            ))}
            <marker
              id="home-arrow"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="8"
              markerHeight="8"
              orient="auto"
            >
              <path d="M0,0.5 L7.5,4 L0,7.5 z" fill="rgba(23,23,26,0.45)" />
            </marker>
          </defs>
          {drawing.lines.map((l) => (
            <path
              key={l.id}
              className={cx("home-map-line", l.dashed && "is-dashed")}
              d={l.d}
              pathLength={1}
              markerEnd="url(#home-arrow)"
              style={{ "--col": l.col } as React.CSSProperties}
            />
          ))}
          {drawing.nodes.map((n) => (
            <g
              key={n.entity.id}
              className="home-map-node"
              transform={`translate(${n.x} ${n.y})`}
              style={{ "--col": n.col } as React.CSSProperties}
              onClick={() => onOpen(n.entity.id)}
            >
              <g className="home-map-card">
                <rect width={ARCH_W} height={ARCH_H} rx="16" />
                <circle cx="23" cy="28" r="7" fill={`url(#sw-${ENTITY_SWATCH[n.entity.type]})`} />
                <text className="home-map-kind" x="38" y="33">
                  {ENTITY_LABELS[n.entity.type]}
                </text>
                <text className="home-map-name" x="16" y="66">
                  {clip(displayName(n.entity), 16)}
                </text>
              </g>
            </g>
          ))}
        </svg>
      ) : (
        <p className="home-map-empty">
          The docs don't describe components yet. The doc map shows how the docs link instead.
        </p>
      )}
      <figcaption className="home-map-chips">
        <span className="home-chip">
          <span className="home-chip-dot" style={{ background: swatchFill("apricot") }} />
          {plural(counts.features, "feature")}
        </span>
        <span className="home-chip">
          <span className="home-chip-dot" style={{ background: swatchFill("sky") }} />
          {plural(counts.components, "component")}
          {drawing && drawing.hidden > 0 && `, ${drawing.hidden} more on the map`}
        </span>
      </figcaption>
    </figure>
  );
}
