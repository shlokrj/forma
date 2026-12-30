import { useEffect, useMemo, useRef, useState } from "react";
import { AmroName } from "./AmroName";
import { Credit } from "./Credit";
import { fetchQuestions, type DocKind, type ScanPayload } from "../api";
import { architectureGraph } from "../archGraph";
import { isAlert } from "../checks";
import {
  KIND_SWATCH,
  isFromCode,
  kindOfEntity,
  SWATCHES,
  kindLabel,
  deepOf,
  swatchFill,
  tintOf,
  type Swatch,
} from "../kinds";
import { displayName, type ModelIndex } from "../model";
import { stackLine } from "../codeModel";
import type { Route, View } from "../route";
import type { Entity } from "../api";
import { cx } from "./DocMapView";
import { sourceName } from "./TopBar";
import { Lines } from "./Lines";
import { ArrowMarker } from "./ArrowMarker";
import { Icon, VIEW_ICON } from "./Icon";
import { PlayMark } from "./SiteBar";
import { Face, Name } from "./People";
import { isGroup, useProjectHistory, whoChanged, workers } from "../people";
import { ago } from "../ago";
import { Versions } from "./Versions";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  /** The project read from its code alone (decision 028). */
  codeIx: ModelIndex;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  /** Another version of the project was opened from here. */
  onOpened?: (next: ScanPayload) => void;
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

/** The project's first page: what the docs describe, drawn small, and the ways to read it. */
export function OverviewView({ scan, ix, codeIx, navigate, onOpened }: Props) {
  const { name, detail } = sourceName(scan);
  const facts = useMemo(() => projectFacts(scan, ix), [scan, ix]);
  const ways = useMemo(() => waysToRead(scan, facts), [scan, facts]);
  const [active, setActive] = useState<string>(ways[0]!.id);
  const way = ways.find((w) => w.id === active) ?? ways[0]!;
  const map = scan.codeMap;
  const noDocs = scan.docs.length === 0;
  const codeTour = useMemo(() => architectureGraph(codeIx).relations.length > 0, [codeIx]);
  // The small map shows what the docs describe, or, when they name no parts, the code.
  const drawn = facts.components + facts.decisions > 0 || !map.parts.length ? "docs" : "code";
  const stack = map.files
    ? `${stackLine(map)}${map.frameworks.length ? `, built with ${listing(map.frameworks.slice(0, 3))}` : ""}`
    : "";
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
          <h1>See how {headingName(scan, name)} fits together</h1>
          {noDocs ? (
            <>
              <p className="home-lede">
                {map.about ? `${map.about} ` : ""}
                It has no docs yet, so Forma read the code: {plural(map.files, "file")} of {stack},
                in {plural(map.parts.length, "part")}
                {map.services.length
                  ? ` that talk to ${listing(map.services.slice(0, 3).map((x) => x.name))}${map.services.length > 3 ? " and more" : ""}`
                  : ""}
                .
              </p>
              <div className="home-actions">
                {codeTour && (
                  <button
                    type="button"
                    className="btn btn-ink btn-lg"
                    onClick={() => navigate({ view: "architecture", from: "code", tour: true })}
                  >
                    <PlayMark />
                    Take the tour
                  </button>
                )}
                <button
                  type="button"
                  className={cx("btn btn-lg", !codeTour && "btn-ink")}
                  onClick={() => navigate({ view: "architecture", from: "code" })}
                >
                  <Icon name="parts" />
                  Open the map
                </button>
              </div>
            </>
          ) : (
            <>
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
                    onClick={() => navigate({ view: "architecture", from: "docs", tour: true })}
                  >
                    <PlayMark />
                    Take the tour
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ink btn-lg"
                    onClick={() => navigate({ view: "docs" })}
                  >
                    <Icon name="doc" />
                    Open the docs
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-lg"
                  onClick={() => navigate({ view: "ask" })}
                >
                  <Icon name="ask" />
                  Ask Amro
                </button>
              </div>
              {stack && (
                <p className="home-stack">
                  The code is {plural(map.files, "file")} of {stack}.
                </p>
              )}
            </>
          )}
          {onOpened && <VersionLine scan={scan} onOpened={onOpened} />}
        </div>
        <MiniMap
          ix={drawn === "code" ? codeIx : ix}
          scan={scan}
          onOpen={(id) => navigate({ view: "architecture", from: drawn, entity: id })}
          onDocs={() => navigate({ view: "docs" })}
        />
      </section>

      {ways.length > 1 && (
        <section className="home-ways reveal" aria-labelledby="home-ways-title">
          <h2 id="home-ways-title">
            <Icon name="overview" size={20} />
            Ways to read it
          </h2>
          <div className="home-ways-grid">
            <ul className="home-ways-list" role="tablist" aria-orientation="vertical">
              {ways.map((w) => (
                <li key={w.id} role="presentation">
                  <button
                    type="button"
                    role="tab"
                    id={`way-${w.id}`}
                    aria-selected={w.id === active}
                    aria-controls="home-way-panel"
                    className="home-way"
                    style={{ "--dot": swatchFill(w.swatch) } as React.CSSProperties}
                    onClick={() => setActive(w.id)}
                    onMouseEnter={() => setActive(w.id)}
                    onFocus={() => setActive(w.id)}
                  >
                    {w.label}
                  </button>
                </li>
              ))}
            </ul>
            <div
              id="home-way-panel"
              role="tabpanel"
              aria-labelledby={`way-${way.id}`}
              className="home-way-panel"
              style={
                {
                  "--light": tintOf(way.swatch),
                  "--deep": deepOf(way.swatch),
                } as React.CSSProperties
              }
            >
              <div key={way.id} className="home-way-body">
                <h3>{way.title}</h3>
                <p>
                  <Lines of={way.text.split(/(?<=\.) (?=[A-Z])/)} />
                </p>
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
                  onClick={() =>
                    navigate({ view: way.view, ...(way.from ? { from: way.from } : {}) })
                  }
                >
                  <Icon name={VIEW_ICON[way.view]} />
                  Open {way.label}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      <Team scan={scan} codeIx={codeIx} navigate={navigate} />

      {questions.length > 0 && (
        <section className="home-questions reveal" aria-labelledby="home-questions-title">
          <h2 id="home-questions-title">
            <Icon name="question" size={20} />
            Questions to try
          </h2>
          <ul>
            {questions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  className="home-question"
                  onClick={() => navigate({ view: "ask", q })}
                >
                  <Icon name="ask" />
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
              ? `Amro (${scan.readBy.model}) read ${scan.readBy.docs} ${scan.readBy.docs === 1 ? "doc" : "docs"} to find features, components and milestones. Forma’s rules read the rest.`
              : undefined
          }
        >
          {scan.readBy ? (
            <>
              Read by <AmroName />,{" "}
            </>
          ) : (
            "Last read "
          )}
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
  id: string;
  view: View;
  /** For the architecture: read from the docs or the code. */
  from?: "docs" | "code";
  label: string;
  swatch: Swatch;
  title: string;
  text: string;
  figures: { label: string; value: string }[];
}

function waysToRead(scan: ScanPayload, f: Facts): Way[] {
  const map = scan.codeMap;
  const code: Way = {
    id: "code",
    view: "architecture",
    from: "code",
    label: "Code",
    swatch: "sea",
    title: "What the code is made of",
    text: "Each main folder as a part, with arrows for what it imports and the services it talks to. It is read from the code alone, so it shows the project as it is built.",
    figures: [
      { label: "Parts", value: String(map.parts.length) },
      { label: "Files", value: map.files.toLocaleString() },
    ],
  };
  if (!scan.docs.length) return map.files ? [code] : [];
  const ways: Way[] = [
    {
      id: "architecture",
      view: "architecture",
      from: "docs",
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
      id: "features",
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
      id: "timeline",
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
      id: "checks",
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
      id: "docs",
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
  const ordered = [...ways.filter(has), ...ways.filter((w) => !has(w))];
  // The code's own map sits beside the docs' architecture, or leads when the docs name no parts.
  if (map.files) ordered.splice(has(ways[0]!) ? 1 : 0, 0, code);
  return ordered;
}

/** Keep names on one line of a small card. */
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The picture keeps one size whatever the project's: one part and its neighbours. */
const SIDE_W = 172;
const SIDE_H = 54;
const MID_W = 192;
const MID_H = 84;
const GAP = 14;
/** How far from the middle card the arrows on one side meet, and how far short of a card they stop. */
const LEAD = 16;
const SHORT = 2;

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
  /** Where "and N more" is written: its text position and which way it runs from there. */
  more: { x: number; y: number; anchor: "start" | "middle" | "end"; n: number } | null;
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
    // Wide enough that an arrow bends gently between a column and the middle card.
    const w = 720;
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
        more: more
          ? {
              x: x + SIDE_W / 2,
              y: top + shown.length * (SIDE_H + GAP + 2) + SIDE_H / 2 + 4,
              anchor: "middle",
              n: more,
            }
          : null,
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
    // On the row's own label line, at its right end: below the cards is where the arrows run.
    const right = left + shown.length * SIDE_W + (shown.length - 1) * GAP;
    const moreAt = more ? { x: right, y: labelY, anchor: "end" as const, n: more } : null;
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

export interface FocusLink {
  key: string;
  d: string;
  dashed: boolean;
  /** The short piece between where one side's arrows meet and the middle card. */
  stub: boolean;
  arrow: boolean;
}

/**
 * The arrows of the focus map, in the direction each relation runs. Those on one side meet at one
 * point a little way from the middle card and go on to it as one, so it takes a single arrowhead;
 * each leaves and arrives level, and stops just short of the card it points at.
 */
export function focusLinks(l: Layout): FocusLink[] {
  const m = l.mid;
  const out: FocusLink[] = [];
  // Along the flow: x when wide, y on a phone. Across it: the other.
  const at = (along: number, across: number): [number, number] =>
    l.vertical ? [across, along] : [along, across];
  const curve = (a: [number, number], b: [number, number]) => {
    const [a0, a1] = l.vertical ? [a[1], a[0]] : a;
    const [b0, b1] = l.vertical ? [b[1], b[0]] : b;
    const k = (b0 - a0) / 2;
    const c1 = at(a0 + k, a1);
    const c2 = at(b0 - k, b1);
    return `M${a[0]},${a[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${b[0]},${b[1]}`;
  };
  const line = (a: [number, number], b: [number, number]) => `M${a[0]},${a[1]} L${b[0]},${b[1]}`;
  const midAcross = l.vertical ? m.x + MID_W / 2 : m.y + MID_H / 2;
  const midStart = l.vertical ? m.y : m.x;
  const midEnd = l.vertical ? m.y + MID_H : m.x + MID_W;
  const sideSize = l.vertical ? SIDE_H : SIDE_W;
  const sideAcross = (n: Placed) => (l.vertical ? n.x + SIDE_W / 2 : n.y + SIDE_H / 2);
  const sideStart = (n: Placed) => (l.vertical ? n.y : n.x);
  for (const g of l.groups) {
    if (!g.cards.length) continue;
    if (g.dir === "in") {
      const meet = at(midStart - LEAD, midAcross);
      for (const n of g.cards) {
        const from = at(sideStart(n) + sideSize, sideAcross(n));
        out.push({
          key: `in-${n.entity.id}`,
          d: curve(from, meet),
          dashed: n.dashed,
          stub: false,
          arrow: false,
        });
      }
      out.push({
        key: "in-stub",
        d: line(meet, at(midStart - SHORT, midAcross)),
        dashed: false,
        stub: true,
        arrow: true,
      });
    } else {
      const meet = at(midEnd + LEAD, midAcross);
      out.push({
        key: "out-stub",
        d: line(at(midEnd, midAcross), meet),
        dashed: false,
        stub: true,
        arrow: false,
      });
      for (const n of g.cards) {
        out.push({
          key: `out-${n.entity.id}`,
          d: curve(meet, at(sideStart(n) - SHORT, sideAcross(n))),
          dashed: n.dashed,
          stub: false,
          arrow: true,
        });
      }
    }
  }
  return out;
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
    const code = ix.model.entities.filter(isFromCode);
    const services = code.filter((e) => e.attrs.kind === "service").length;
    return code.length
      ? { features: 0, components: code.length - services, services, code: true }
      : { features: by("feature"), components: by("component") + by("ui-component"), code: false };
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
            fill={`url(#sw-${kindOfEntity(e).swatch})`}
          />
          <text className="home-map-kind" x={mid ? 34 : 28} y={mid ? 30 : 23}>
            {kindOfEntity(e).label}
          </text>
          <text
            className={cx("home-map-name", mid && "is-focus")}
            x={mid ? 16 : 13}
            y={mid ? 60 : 42}
          >
            {clip(displayName(e), mid ? 18 : 20)}
          </text>
        </g>
      </g>
    );
  };

  const links = layout ? focusLinks(layout) : [];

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
            <ArrowMarker id="home-arrow" />
          </defs>
          {links.map((l) => (
            <path
              key={l.key}
              className={cx("home-map-line", l.dashed && "is-dashed", l.stub && "is-stub")}
              d={l.d}
              pathLength={1}
              {...(l.arrow && { markerEnd: "url(#home-arrow)" })}
              style={{ "--col": 1 } as React.CSSProperties}
            />
          ))}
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
                  x={g.more.x}
                  y={g.more.y}
                  textAnchor={g.more.anchor}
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
            <span
              className="home-chip-dot"
              style={{ background: swatchFill(counts.code ? "lilac" : "sky") }}
            />
            {counts.code
              ? `${plural(counts.components, "part")} in the code`
              : plural(counts.components, "component")}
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
                      "--bar": deepOf(KIND_SWATCH[kind]),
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

/**
 * Who made it, in a group project (decision 035): each person, how much of it, when last, and
 * the parts of the code and the docs they changed most. A project one person made skips this.
 */
function Team({
  scan,
  codeIx,
  navigate,
}: {
  scan: ScanPayload;
  codeIx: ModelIndex;
  navigate: Props["navigate"];
}) {
  const { history } = useProjectHistory();
  const team = useMemo(() => {
    if (!isGroup(history)) return null;
    const h = history;
    // Each person's changes in each part of the code, and in the docs.
    const areas = [
      ...scan.codeMap.parts.map((p) => ({
        id: p.id as string | null,
        name: codeIx.byId.get(p.id)?.name ?? p.name,
        files: p.files,
      })),
      { id: null, name: "Docs", files: scan.docs.map((d) => d.path) },
    ];
    const most = new Map<number, { id: string | null; name: string; changes: number }[]>();
    for (const a of areas) {
      for (const s of whoChanged(h, a.files)) {
        const list = most.get(s.index) ?? [];
        list.push({ id: a.id, name: a.name, changes: s.changes });
        most.set(s.index, list);
      }
    }
    const ids = workers(h);
    const made = ids.reduce((n, i) => n + h.people[i]!.commits, 0);
    return {
      people: ids.slice(0, 8).map((i) => ({
        index: i,
        person: h.people[i]!,
        share: h.people[i]!.commits / made,
        areas: (most.get(i) ?? []).sort((a, b) => b.changes - a.changes).slice(0, 3),
      })),
      more: ids.length - Math.min(ids.length, 8),
      commits: h.commits.length,
      deeper: h.more,
    };
  }, [history, scan, codeIx]);
  if (!team) return null;
  return (
    <section className="home-team reveal" aria-labelledby="home-team-title">
      <h2 id="home-team-title">
        <Icon name="people" size={20} />
        Who made it
      </h2>
      <p className="home-team-lede">
        {team.people.length + team.more} people, from{" "}
        {team.deeper ? `the last ${team.commits} commits` : `all ${team.commits} commits`}. Each
        part they changed most is a link to it.
      </p>
      <ul className="home-team-list">
        {team.people.map(({ index, person, share, areas }) => (
          <li key={index}>
            <Face person={person} size={40} />
            <div className="home-team-who">
              <p className="home-team-name">
                <Name person={person} />
              </p>
              <p className="home-team-meta">
                {person.commits} {person.commits === 1 ? "commit" : "commits"},{" "}
                {Math.round(share * 100)}%, last {ago(person.last)}
              </p>
            </div>
            <div className="home-team-areas">
              {areas.length ? (
                areas.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    className="home-team-area"
                    onClick={() =>
                      a.id
                        ? navigate({ view: "architecture", from: "code", entity: a.id })
                        : navigate({ view: "docs" })
                    }
                  >
                    {a.name}
                  </button>
                ))
              ) : (
                <span className="muted">Files Forma doesn’t map</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {team.more > 0 && <p className="home-team-more">And {team.more} more, with fewer commits.</p>}
    </section>
  );
}

/** Which version of a GitHub repo this is, and the way to the others (decision 035). */
function VersionLine({
  scan,
  onOpened,
}: {
  scan: ScanPayload;
  onOpened: (next: ScanPayload) => void;
}) {
  const [open, setOpen] = useState(false);
  const s = scan.source;
  if (s.type !== "github" || !s.commit) return null;
  return (
    <>
      <p className="home-version">
        {s.pinned
          ? "Reading it as it was at commit "
          : `Reading the latest${s.ref ? ` on ${s.ref}` : ""}, commit `}
        <code>{s.commit.slice(0, 7)}</code>.{" "}
        <button type="button" className="link-btn" onClick={() => setOpen(true)}>
          {s.pinned ? "Other versions" : "Earlier versions"}
        </button>
      </p>
      <Versions
        scan={scan}
        open={open}
        onClose={() => setOpen(false)}
        onOpened={(next) => {
          setOpen(false);
          onOpened(next);
        }}
      />
    </>
  );
}
