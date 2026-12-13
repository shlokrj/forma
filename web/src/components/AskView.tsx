import { useEffect, useMemo, useRef, useState } from "react";
import {
  askAgent,
  fetchAnswer,
  fetchQuestions,
  type Answer,
  type AnswerGroup,
  type AnswerItem,
  type AskResult,
  type ScanPayload,
} from "../api";
import { answerMap, MAP, type AnswerMap } from "../answerMap";
import { VERIFY_LABELS } from "../checks";
import { ENTITY_LABELS, ENTITY_SWATCH, swatchVars } from "../kinds";
import { displayName, entityRoute, type ModelIndex } from "../model";
import { VIEW_LABELS, type Route } from "../route";
import { AgentAnswer, type AgentRun } from "./AgentAnswer";
import { Lines } from "./Lines";
import { cx } from "./DocMapView";
import { SourceLink } from "./SourceLink";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
}

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; result: AskResult }
  | { status: "error"; message: string };

/** Ask the project a question; the answer cites the doc and code lines it comes from. */
export function AskView({ scan, ix, route, navigate }: Props) {
  const asked = route.q?.trim() ?? "";
  const [draft, setDraft] = useState(asked);
  const [state, setState] = useState<State>({ status: "idle" });
  const [questions, setQuestions] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const [run, setRun] = useState<AgentRun | null>(null);
  /** Earlier questions and answers, so a follow-up can say "and what about…". */
  const turns = useRef<{ question: string; answer: string }[]>([]);

  useEffect(() => setDraft(asked), [asked]);

  // The agent answers every question: Forma's own reader, or a model the server found. The
  // rules' structured answer shows below it.
  useEffect(() => {
    if (!asked) {
      setRun(null);
      return;
    }
    const stop = new AbortController();
    const steps: string[] = [];
    setRun({ status: "running", steps: [] });
    askAgent(
      asked,
      turns.current.filter((t) => t.question !== asked).slice(-3),
      (e) => {
        if (e.type === "start") {
          setRun((r) => r && { ...r, model: e.model, provider: e.provider });
        } else if (e.type === "step") {
          steps.push(e.label);
          setRun((r) => r && { ...r, steps: [...steps] });
        } else if (e.type === "answer") {
          turns.current = [...turns.current, { question: asked, answer: e.text }].slice(-6);
          setRun((r) => r && { ...r, status: "done", answer: e.text });
        } else {
          setRun((r) => r && { ...r, status: "error", error: e.message });
        }
      },
      stop.signal,
    ).catch((err: Error) => {
      if (stop.signal.aborted) return;
      setRun((r) => r && { ...r, status: "error", error: err.message });
    });
    return () => stop.abort();
  }, [asked]);

  // Ask again after every scan: the answer is about the docs as they are now.
  useEffect(() => {
    if (!asked) {
      setState({ status: "idle" });
      return;
    }
    let live = true;
    setState((s) => (s.status === "ready" ? s : { status: "loading" }));
    fetchAnswer(asked).then(
      (result) => live && setState({ status: "ready", result }),
      (err: Error) => live && setState({ status: "error", message: err.message }),
    );
    return () => {
      live = false;
    };
  }, [asked, scan]);

  useEffect(() => {
    let live = true;
    // The reader answers broad questions too; lead with those, then the project's own names.
    // The feature Forma is surest of, with a name that reads as a question.
    const feature = scan.model.entities
      .filter((e) => e.type === "feature" && e.confidence >= 0.6 && e.name.length <= 32)
      .sort((a, b) => b.confidence - a.confidence)[0];
    const broad = [
      "What is this project about?",
      "What should I build next?",
      ...(feature ? [`How does ${displayName(feature)} work?`] : []),
    ];
    const merge = (more: string[]) =>
      [...broad, ...more.filter((q) => !broad.includes(q))].slice(0, 6);
    fetchQuestions().then(
      (r) => live && setQuestions(merge(r.questions)),
      () => live && setQuestions(merge([])),
    );
    return () => {
      live = false;
    };
  }, [scan]);

  useEffect(() => {
    if (!asked) input.current?.focus();
  }, [asked]);

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    setDraft(text);
    navigate({ q: text, entity: null });
  };

  const open = (path: string, line: number) => navigate({ doc: path, line });

  const result = state.status === "ready" ? state.result : null;
  const answer = result && !("error" in result) ? result : null;

  return (
    <main className="ask" aria-label="Ask">
      <div className="ask-col">
        <header className="checks-head">
          <h1>Ask about {scan.source.type === "github" ? scan.source.repo : "this project"}</h1>
          <p>
            <Lines
              of={[
                "Ask in your own words.",
                "The answer says which lines of the docs it comes from.",
              ]}
            />
          </p>
        </header>
        <form
          className="ask-form"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            ask(draft);
          }}
        >
          <div className="ask-row">
            <input
              id="ask-q"
              aria-label="Your question"
              ref={input}
              className="ask-input"
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask a question"
              autoComplete="off"
              maxLength={500}
            />
            <button type="submit" className="btn ask-submit" disabled={!draft.trim()}>
              Ask
            </button>
          </div>
        </form>

        {state.status === "idle" && (
          <Suggestions questions={questions} onAsk={ask} lead="Or start with one of these" />
        )}
        {run && <AgentAnswer run={run} onOpen={open} />}
        {!run && state.status === "loading" && <p className="ask-status">Reading the docs…</p>}
        {!run && state.status === "error" && (
          <p className="ask-status" role="alert">
            Couldn't get an answer. {state.message}
          </p>
        )}
        {!run && result && "error" in result && (
          <div className="ask-unread" role="status">
            <p>{result.error}</p>
            <Suggestions questions={result.suggestions} onAsk={ask} lead="Or try one of these" />
          </div>
        )}
        {answer && run && answer.query.kind !== "about" && (
          <h2 className="ask-model-head">From the project model</h2>
        )}
        {answer && run && answer.query.kind === "about" && (
          <ViewButton answer={answer} ix={ix} navigate={navigate} />
        )}
        {answer && !(run && answer.query.kind === "about") && (
          <AnswerBody
            key={answer.question}
            answer={answer}
            understood={answer.understood}
            scan={scan}
            ix={ix}
            navigate={navigate}
            onOpen={open}
          />
        )}
      </div>
    </main>
  );
}

function Suggestions({
  questions,
  onAsk,
  lead,
}: {
  questions: string[];
  onAsk: (q: string) => void;
  lead: string;
}) {
  if (!questions.length) return null;
  return (
    <section className="ask-suggest" aria-label={lead}>
      <h2>{lead}</h2>
      <ul>
        {questions.map((q) => (
          <li key={q}>
            <button type="button" className="idea-chip" onClick={() => onAsk(q)}>
              {q}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AnswerBody({
  answer,
  understood,
  scan,
  ix,
  navigate,
  onOpen,
}: {
  answer: Answer;
  understood: string;
  scan: ScanPayload;
  ix: ModelIndex;
  navigate: Props["navigate"];
  onOpen: (path: string, line: number) => void;
}) {
  const map = useMemo(() => answerMap(scan.model, answer), [scan.model, answer]);
  const openItem = (item: AnswerItem) => {
    const cite = item.cite[0];
    if (item.ref.kind === "entity") {
      const e = ix.byId.get(item.ref.id);
      const dest = e ? entityRoute(ix, e) : null;
      if (dest) return navigate({ ...dest, doc: null, line: null, q: null });
    }
    if (item.ref.kind !== "entity") return onOpen(item.ref.path, cite?.startLine ?? 1);
    if (cite) onOpen(cite.path, cite.startLine);
  };
  const view = viewLink(answer, ix);

  return (
    <article className="ask-answer" aria-live="polite">
      <p className="ask-read">Read as: {understood}</p>
      <p className="ask-summary">{answer.summary}</p>
      {view && (
        <p className="ask-views">
          <button
            type="button"
            className="btn"
            onClick={() => navigate({ ...view.route, doc: null, line: null, q: null })}
          >
            {view.label}
          </button>
        </p>
      )}
      {map && <ImpactMap map={map} onOpen={(id) => openItemById(id, answer, openItem)} />}
      {answer.groups.map((g) => (
        <Group
          key={g.id}
          group={g}
          onItem={openItem}
          onOpen={onOpen}
          showCheck={answer.query.kind !== "gaps"}
        />
      ))}
    </article>
  );
}

/** The reader already describes the thing asked about; this just offers its view. */
function ViewButton({
  answer,
  ix,
  navigate,
}: {
  answer: Answer;
  ix: ModelIndex;
  navigate: Props["navigate"];
}) {
  const view = viewLink(answer, ix);
  if (!view) return null;
  return (
    <p className="ask-views ask-views-after">
      <button
        type="button"
        className="btn"
        onClick={() => navigate({ ...view.route, doc: null, line: null, q: null })}
      >
        {view.label}
      </button>
    </p>
  );
}

function openItemById(id: string, answer: Answer, open: (item: AnswerItem) => void) {
  for (const g of answer.groups) {
    const item = g.items.find((i) => i.ref.kind === "entity" && i.ref.id === id);
    if (item) return open(item);
  }
  const target = answer.focus[0];
  if (target) open({ ref: target, label: "", why: "", depth: 0, cite: [] });
}

/** The view that already shows this answer best, highlighted. */
function viewLink(answer: Answer, ix: ModelIndex): { label: string; route: Partial<Route> } | null {
  const focus = answer.focus[0];
  if (!focus) return null;
  if (focus.kind !== "entity") {
    return {
      label: `Open ${focus.path.split("/").pop()}`,
      route: { doc: focus.path, line: null },
    };
  }
  const e = ix.byId.get(focus.id);
  const dest = e ? entityRoute(ix, e) : null;
  if (!e || !dest) return null;
  return {
    label: `Show ${displayName(e)} in ${VIEW_LABELS[dest.view]}`,
    route: dest,
  };
}

function Group({
  group,
  onItem,
  onOpen,
  showCheck,
}: {
  group: AnswerGroup;
  onItem: (item: AnswerItem) => void;
  onOpen: (path: string, line: number) => void;
  /** Gap groups already say how each item stands. */
  showCheck: boolean;
}) {
  const more = group.total - group.items.length;
  // A tag says what each item is, when the group's title does not.
  const mixed = new Set(group.items.map((i) => i.type ?? i.ref.kind)).size > 1;
  return (
    <section className="ask-group" aria-labelledby={`ask-g-${group.id}`}>
      <h2 id={`ask-g-${group.id}`}>
        {group.title}
        <span className="ask-count">{group.total.toLocaleString("en")}</span>
      </h2>
      <ol>
        {group.items.map((item, i) => (
          <Item
            key={`${refKey(item)}-${i}`}
            item={item}
            onItem={onItem}
            onOpen={onOpen}
            showTag={mixed}
            showCheck={showCheck}
          />
        ))}
      </ol>
      {more > 0 && (
        <p className="ask-more">
          And {more.toLocaleString("en")} more. Ask about one feature or milestone to narrow it.
        </p>
      )}
    </section>
  );
}

const refKey = (i: AnswerItem) =>
  i.ref.kind === "entity" ? i.ref.id : `${i.ref.kind}:${i.ref.path}`;

function Item({
  item,
  onItem,
  onOpen,
  showTag,
  showCheck,
}: {
  item: AnswerItem;
  onItem: (item: AnswerItem) => void;
  onOpen: (path: string, line: number) => void;
  showTag: boolean;
  showCheck: boolean;
}) {
  const kind =
    item.type !== undefined
      ? { label: ENTITY_LABELS[item.type], swatch: ENTITY_SWATCH[item.type] }
      : item.ref.kind === "code"
        ? { label: "code", swatch: "slate" as const }
        : { label: "doc", swatch: "fog" as const };
  const alert = item.check === "contradicted" || item.check === "missing" || item.check === "stale";
  return (
    <li className="ask-item">
      <div className="ask-item-body">
        {showTag && (
          <span className="ask-tag" style={swatchVars(kind.swatch)}>
            {kind.label}
          </span>
        )}
        <button
          type="button"
          className={cx("ask-label", item.ref.kind !== "entity" && "is-path")}
          onClick={() => onItem(item)}
        >
          {item.label}
        </button>
        {showCheck && item.check && (
          <span className={cx("ask-check", alert ? "is-alert" : `is-${item.check}`)}>
            {VERIFY_LABELS[item.check]}
          </span>
        )}
        <p className="ask-why">{item.why}</p>
        {item.cite.length > 0 && (
          <p className="ask-cites">
            {item.cite.slice(0, 6).map((a) => (
              <SourceLink key={`${a.path}:${a.startLine}`} anchor={a} onOpen={onOpen} />
            ))}
          </p>
        )}
      </div>
    </li>
  );
}

/** What a change reaches, column by column, along the relations it spread by. */
function ImpactMap({ map, onOpen }: { map: AnswerMap; onOpen: (id: string) => void }) {
  return (
    <figure className="ask-map" aria-label="What the change reaches">
      <div className="ask-map-scroll">
        <div className="ask-map-canvas" style={{ width: map.width, height: map.height }}>
          <svg width={map.width} height={map.height} aria-hidden="true">
            {map.edges.map((e) => {
              const x1 = e.from.x + MAP.colW;
              const y1 = e.from.y + MAP.nodeH / 2;
              const x2 = e.to.x;
              const y2 = e.to.y + MAP.nodeH / 2;
              const mid = (x1 + x2) / 2;
              const d = `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
              return (
                <g key={e.id} style={{ "--col": e.from.col } as React.CSSProperties}>
                  <path d={d} className="ask-map-lit" pathLength={1} />
                  <path d={d} className="ask-map-line" pathLength={1} />
                </g>
              );
            })}
          </svg>
          {map.nodes.map((n) => (
            <button
              key={n.id}
              type="button"
              className={cx("ask-node", n.col === 0 && "is-changed")}
              style={
                {
                  left: n.x,
                  top: n.y,
                  width: MAP.colW,
                  height: MAP.nodeH,
                  "--col": n.col,
                  ...swatchVars(n.entity ? ENTITY_SWATCH[n.entity.type] : "slate"),
                } as React.CSSProperties
              }
              onClick={() => onOpen(n.id)}
              title={n.label}
            >
              <span className="ask-node-type">
                {n.entity ? ENTITY_LABELS[n.entity.type] : "changed file"}
              </span>
              <span className="ask-node-name">{n.label}</span>
            </button>
          ))}
          {map.more.map((m) => (
            <span
              key={m.col}
              className="ask-node-more"
              style={
                { left: m.x, top: m.y, width: MAP.colW, "--col": m.col } as React.CSSProperties
              }
            >
              and {m.count} more
            </span>
          ))}
        </div>
      </div>
      <figcaption>
        Left to right: what changes, then what it reaches, one step at a time. Lines follow the
        relations in the docs.
      </figcaption>
    </figure>
  );
}
