import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildPrompt } from "../../../src/idea/brief";
import { applyEdits, hasEdits, keyed, NO_EDITS, withEdit } from "../../../src/idea/edits";
import { MAX_IDEA } from "../../../src/idea/types";
import { useAgentStatus } from "../agentStatus";
import { askIdea, fetchInfo, type IdeaForm, type ScanPayload } from "../api";
import {
  answerTo,
  draftName,
  loadDrafts,
  MAX_TURNS,
  newDraft,
  pickedFiles,
  questionsToShow,
  removeDraft,
  saveDraft,
  settled,
  shapedText,
  signature,
  withAnswer,
  type IdeaDraft,
} from "../ideaDraft";
import { swatchVars } from "../kinds";
import { useMedia } from "../narrow";
import { HOME_HASH, IDEA_HASH, ideaHash, type IdeaTab } from "../route";
import { useRequest, useShaping } from "../shaping";
import { onTwice } from "../twice";
import { withTransition } from "../transition";
import { promptChange } from "../promptDiff";
import { cx, reduceMotion } from "./DocMapView";
import { EditIdea, type Editing } from "./EditIdea";
import { IdeaAsk } from "./IdeaAsk";
import { IdeaFiles } from "./IdeaFiles";
import { IdeaMap } from "./IdeaMap";
import { IdeaQuestions } from "./IdeaQuestions";
import { IdeasDialog } from "./IdeasDialog";
import { Lines } from "./Lines";
import { Busy } from "./Busy";
import { OpenDialog } from "./OpenProject";
import { isTyping, KeysButton, ShortcutsDialog } from "./Shortcuts";
import { SiteBar, SiteFoot } from "./SiteBar";
import { StartBox, StartTry } from "./StartBox";
import { Tabs, type TabItem } from "./Tabs";

export const EXAMPLES: { label: string; text: string }[] = [
  {
    label: "Chores for roommates",
    text: "A phone app for roommates to split chores. People can add a chore, swap turns with someone and see who is behind. It reminds whoever is next.",
  },
  {
    label: "Birds in a recording",
    text: "A web app for birdwatchers. They upload a recording from a walk, an AI model names the birds in it, and it keeps a list of what they heard, where and when.",
  },
  {
    label: "Tidy a photo folder",
    text: "A command line tool that sorts a folder of photos into folders by trip. It can undo what it did, show what it would do first, and it never deletes anything. No accounts and no server.",
  },
];

/** What ⌘Z steps through: not the words and answers, whose fields have an undo of their own. */
type ByHand = Pick<IdeaDraft, "edits" | "choices">;
const byHand = ({ edits, choices }: IdeaDraft): ByHand => ({ edits, choices });
const MAX_UNDO = 50;

/** Enough to go on. */
export const enoughWords = (text: string) => text.trim().split(/\s+/).length >= 3;

/** Narrower than this the prompt has no room beside the rest, and is a tab of its own. */
const BESIDE = "(min-width: 1101px)";

/** An idea given form: what it is made of, what is open, and a prompt that gets its docs written. */
export function IdeaPage({
  id,
  show,
  project,
  onOpened,
}: {
  /** One begun before; a new one without it. */
  id: string | null;
  show: IdeaTab;
  /** The project that is open behind this page, if one is. */
  project: string | null;
  onOpened: (scan: ScanPayload) => void;
}) {
  const [draft, setDraft] = useState<IdeaDraft>(
    () => loadDrafts().find((d) => d.id === id) ?? newDraft(),
  );
  const [writing, setWriting] = useState(!draft.form);
  const { busy, error, run, stop, clear } = useShaping();
  const [opening, setOpening] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const beside = useMedia(BESIDE);
  const [picked, setPicked] = useState(show);
  const tab = beside && picked === "prompt" ? "overview" : picked;

  // The address names the idea once there is one, so a reload or a link from home finds it again.
  useEffect(() => {
    saveDraft(draft);
    history.replaceState(null, "", draft.text.trim() ? ideaHash(draft.id, picked) : IDEA_HASH);
  }, [draft, picked]);

  /** Each tab is a step back for the browser, as a project's views are. */
  const go = useCallback((to: IdeaTab) => {
    history.pushState(null, "", location.hash);
    setPicked(to);
    page.current?.scrollTo(0, 0);
  }, []);

  // What was changed by hand, to step back through and forward again.
  const past = useRef<ByHand[]>([]);
  const future = useRef<ByHand[]>([]);
  const change = (next: Partial<IdeaDraft>) => {
    if (next.edits || next.choices) {
      past.current = [...past.current, byHand(draft)].slice(-MAX_UNDO);
      future.current = [];
    }
    setDraft((d) => ({ ...d, ...next }));
  };
  const step = (from: typeof past, to: typeof past) => {
    const then = from.current.at(-1);
    if (!then) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, byHand(draft)];
    setDraft((d) => ({ ...d, ...then }));
  };
  const undo = () => step(past, future);
  const redo = () => step(future, past);

  const shape = async () => {
    const { text, answers } = draft;
    if (!text.trim()) return;
    const form = await run(text, settled(answers));
    if (!form) return;
    withTransition(() => {
      change({ form, shapedFrom: signature(text, answers) });
      setWriting(false);
      page.current?.scrollTo(0, 0);
    });
  };

  const { form } = draft;
  const shaped = form && !writing ? form : null;
  const tabs = useMemo((): TabItem<IdeaTab>[] => {
    if (!shaped) return [];
    const open = questionsToShow(shaped, draft.answers).filter(
      (q) => !answerTo(draft.answers, q.ask).trim(),
    ).length;
    return [
      { id: "overview", label: "Overview", about: "What it is, its parts and what it does" },
      { id: "questions", label: "Questions", about: "What is still open", count: open },
      {
        id: "files",
        label: "Files",
        about: "The docs your agent will write",
        count: pickedFiles(shaped, draft.choices).length,
      },
      { id: "ask", label: "Ask", about: "Suggestions, and answers about your idea" },
      ...(beside
        ? []
        : [{ id: "prompt" as const, label: "Prompt", about: "What to give your agent" }]),
    ].map((t, i) => ({ ...t, digit: i + 1 })) as TabItem<IdeaTab>[];
  }, [shaped, draft.answers, draft.choices, beside]);

  const [listing, setListing] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const steps = useRef({ undo, redo });
  steps.current = { undo, redo };
  // The number keys open the tabs, as they do in a project, and ? lists every key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.metaKey || e.ctrlKey) {
        if (!tabs.length || e.key.toLowerCase() !== "z") return;
        e.preventDefault();
        if (e.shiftKey) steps.current.redo();
        else steps.current.undo();
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShowKeys(true);
      }
      const to = tabs.find((t) => String(t.digit) === e.key);
      if (to && to.id !== tab) go(to.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tabs, tab, go]);

  return (
    <div className="site idea" ref={page}>
      <SiteBar
        crumb={form ? draftName(draft) : "New idea"}
        onCrumb={() => setListing(true)}
        tabs={
          tabs.length > 0 && (
            <Tabs
              label="This idea"
              tabs={tabs}
              current={tab}
              onPick={(to) => to !== tab && go(to)}
            />
          )
        }
      >
        {project && (
          <a className="btn site-back" href="#/overview">
            <span>Back to {project}</span>
          </a>
        )}
        {form && (
          <a className="btn" href={IDEA_HASH}>
            New idea
          </a>
        )}
        <KeysButton onClick={() => setShowKeys(true)} />
      </SiteBar>
      <ShortcutsDialog of="idea" open={showKeys} onClose={() => setShowKeys(false)} />
      <IdeasDialog
        open={listing}
        onClose={() => setListing(false)}
        current={draft.id}
        onDeleted={(gone) => {
          if (gone === draft.id) location.hash = HOME_HASH;
        }}
      />
      {writing || !form ? (
        <WriteIdea
          text={draft.text}
          onText={(text) => change({ text })}
          onSubmit={() => void shape()}
          error={error}
          busy={busy}
          onStop={stop}
          onCancel={
            form
              ? () =>
                  withTransition(() => {
                    change({ text: shapedText(draft) });
                    setWriting(false);
                  })
              : undefined
          }
          onDelete={
            form
              ? () => {
                  removeDraft(draft.id);
                  location.hash = HOME_HASH;
                }
              : undefined
          }
        />
      ) : (
        <Shaped
          draft={draft}
          form={form}
          tab={tab}
          beside={beside}
          onTab={go}
          change={change}
          undo={undo}
          error={error}
          busy={busy}
          onStop={stop}
          onEdit={() =>
            withTransition(() => {
              setWriting(true);
              clear();
              page.current?.scrollTo(0, 0);
            })
          }
          onShape={() => void shape()}
          onOpen={() => setOpening(true)}
        />
      )}
      <SiteFoot />
      <OpenDialog
        open={opening}
        onClose={() => setOpening(false)}
        onOpened={(scan) => {
          setOpening(false);
          onOpened(scan);
        }}
      />
    </div>
  );
}

/** The idea in the user's own words. */
function WriteIdea({
  text,
  onText,
  onSubmit,
  onCancel,
  onDelete,
  error,
  busy,
  onStop,
}: {
  text: string;
  onText: (text: string) => void;
  onSubmit: () => void;
  onCancel: (() => void) | undefined;
  onDelete: (() => void) | undefined;
  error: string | null;
  busy: boolean;
  onStop: () => void;
}) {
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    const el = field.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const [deleting, setDeleting] = useState(false);
  const left = MAX_IDEA - text.length;
  return (
    <main className="idea-write">
      <h1>What do you want to make?</h1>
      <p className="idea-lede">
        <Lines
          of={[
            "Say it however it comes out.",
            "Forma shows what it's made of and what's still open.",
          ]}
        />
      </p>
      <StartBox
        id="idea-text"
        label="Your idea"
        lines
        value={text}
        maxLength={MAX_IDEA}
        onChange={onText}
        onSubmit={onSubmit}
        placeholder="An app for… People can… It should never…"
        field={field}
        hint={
          left < 500
            ? `${left.toLocaleString()} characters left`
            : onCancel
              ? "Your changes and answers are kept."
              : "A sentence or two is enough."
        }
        error={error}
        action="Give it form"
        ready={enoughWords(text)}
        extra={
          onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
          )
        }
        busy={busy && <Busy title="Giving your idea form" note={text} onStop={onStop} />}
      >
        {onDelete ? (
          <p className="start-try">
            <button
              type="button"
              className="link-btn"
              onClick={() => (deleting ? onDelete() : setDeleting(true))}
              onBlur={() => setDeleting(false)}
            >
              {deleting ? "Delete it for good" : "Delete this idea"}
            </button>
          </p>
        ) : (
          <StartTry
            items={EXAMPLES.map((e) => ({
              label: e.label,
              go: () => {
                onText(e.text);
                field.current?.focus();
              },
            }))}
          />
        )}
      </StartBox>
      <ReaderNote />
    </main>
  );
}

/** Whether this Forma is a hosted site, which can't see folders. Null until it is known. */
function useHosted(): boolean | null {
  const [hosted, setHosted] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void fetchInfo().then((i) => live && setHosted(i.hosted));
    return () => {
      live = false;
    };
  }, []);
  return hosted;
}

/** Who will read the idea, said before it is sent. Its line is kept from the start. */
function ReaderNote() {
  const status = useAgentStatus();
  const hosted = useHosted();
  return (
    <p className="idea-reader">
      {status && hosted !== null && (
        <span>
          {status.ready
            ? `${status.provider} (${status.model}) will read what you write${
                status.source === "local" ? ", on this computer" : ""
              }. Forma keeps it in this browser only.`
            : hosted
              ? "Forma's own rules will read it. It is kept in this browser only."
              : "Forma's own rules will read it, and nothing leaves this computer."}
        </span>
      )}
    </p>
  );
}

function Shaped({
  draft,
  form: read,
  tab,
  beside,
  onTab,
  change,
  undo,
  error,
  busy,
  onStop,
  onEdit,
  onShape,
  onOpen,
}: {
  draft: IdeaDraft;
  /** As Forma read it; what is shown has the user's own changes on it. */
  form: IdeaForm;
  tab: IdeaTab;
  /** Whether the prompt stands beside every tab. */
  beside: boolean;
  onTab: (tab: IdeaTab) => void;
  change: (next: Partial<IdeaDraft>) => void;
  undo: () => void;
  error: string | null;
  busy: boolean;
  onStop: () => void;
  onEdit: () => void;
  onShape: () => void;
  onOpen: () => void;
}) {
  const { text, answers, choices, edits, turns, shapedFrom } = draft;
  const form = useMemo(() => applyEdits(read, edits), [read, edits]);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Held here, so an answer still comes when the tab is left while it is being written.
  const asking = useRequest();
  const [question, setQuestion] = useState("");
  const ask = async (q: string) => {
    setQuestion(q);
    const turn = await asking.run((signal) =>
      askIdea(
        {
          text,
          answers: settled(answers),
          features: form.features,
          parts: form.parts,
          question: q,
          earlier: turns.slice(-3),
        },
        signal,
      ),
    );
    if (turn) change({ turns: [...turns, turn].slice(-MAX_TURNS) });
  };
  const hosted = useHosted();
  const picked = useMemo(() => pickedFiles(form, choices), [form, choices]);
  const prompt = useMemo(
    () => buildPrompt({ idea: text, form, picked, answers }),
    [text, form, picked, answers],
  );
  const [questions, setQuestions] = useState(() => questionsToShow(form, answers));
  const [round, setRound] = useState(0);
  // Set when the idea is shaped, not as someone types: the list holds still under them.
  const seen = useRef(read);
  if (seen.current !== read) {
    seen.current = read;
    setQuestions(questionsToShow(read, answers));
    setRound(round + 1);
  }
  const open = questions.filter((q) => !answerTo(answers, q.ask).trim()).length;
  const changed = signature(text, answers) !== shapedFrom;
  const count = `${picked.length} ${picked.length === 1 ? "file" : "files"}`;
  const rename = form.name ? "Rename it" : "Name it";

  return (
    <main className="idea-shaped">
      {tab === "overview" && (
        <div key="overview" className="idea-main">
          <header className="ws-head" style={swatchVars("apricot")}>
            <span className="ws-tab">idea</span>
            <div className="ws-titlerow">
              <h1
                {...onTwice(
                  () => setEditing({ kind: "name" }),
                  form.name ? "Double-click to rename it" : "Double-click to name it",
                )}
              >
                {form.name ?? "Your idea, so far"}
              </h1>
            </div>
            <p className="idea-summary" {...onTwice(onEdit, "Double-click to edit the idea")}>
              {form.summary}
            </p>
            <dl className="ws-stats">
              <div>
                <dt>Parts</dt>
                <dd>{form.parts.length}</dd>
              </div>
              <div>
                <dt>Features</dt>
                <dd>{form.features.length}</dd>
              </div>
              <div>
                <dt>Questions answered</dt>
                <dd>
                  {questions.length - open} of {questions.length}
                </dd>
              </div>
              <div>
                <dt>Files to write</dt>
                <dd>{picked.length}</dd>
              </div>
            </dl>
            <div className="idea-acts">
              <button
                type="button"
                className="btn btn-ink"
                onClick={() => onTab(open ? "questions" : "files")}
              >
                {open
                  ? `Answer ${open} ${open === 1 ? "question" : "questions"}`
                  : "Pick the files"}
              </button>
              <button type="button" className="btn" onClick={onEdit}>
                Edit the idea
              </button>
              <button type="button" className="btn" onClick={() => setEditing({ kind: "name" })}>
                {rename}
              </button>
              {hasEdits(edits) && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => change({ edits: NO_EDITS })}
                >
                  Undo your changes
                </button>
              )}
            </div>
            <p className="ws-meta">
              {form.by
                ? `Read by ${form.by.provider} (${form.by.model}).`
                : `Read by Forma's own rules, which go only by the words you used.${
                    form.note ? ` ${form.note}` : ""
                  }`}
            </p>
          </header>

          <section className="ws-section">
            <div className="idea-section-head">
              <h2>What it's made of</h2>
              <button
                type="button"
                className="btn"
                onClick={() => setEditing({ kind: "part", key: null })}
              >
                Add a part
              </button>
            </div>
            <IdeaMap
              parts={form.parts}
              onChange={(name) => {
                const part = keyed(read.parts, edits.parts).find((p) => p.item.name === name);
                if (part) setEditing({ kind: "part", key: part.key });
              }}
              onAdd={() => setEditing({ kind: "part", key: null })}
              onRemove={(name) => {
                const part = keyed(read.parts, edits.parts).find((p) => p.item.name === name);
                if (part)
                  change({ edits: { ...edits, parts: withEdit(edits.parts, part.key, null) } });
              }}
              onUndo={undo}
            />
          </section>

          <section className="ws-section">
            <div className="idea-section-head">
              <h2>What it does</h2>
              <div>
                <button type="button" className="btn" onClick={() => onTab("ask")}>
                  See suggestions
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditing({ kind: "feature", key: null })}
                >
                  Add a feature
                </button>
              </div>
            </div>
            {form.features.length > 0 ? (
              <ul className="req-list">
                {keyed(read.features, edits.features).map(({ key, item }) => (
                  <li
                    key={key}
                    className="idea-row"
                    {...onTwice(
                      () => setEditing({ kind: "feature", key }),
                      "Double-click to change it",
                    )}
                  >
                    <strong>{item.name}</strong>
                    <span>{item.what}</span>
                    <button
                      type="button"
                      className="link-btn"
                      aria-label={`Change ${item.name}`}
                      onClick={() => setEditing({ kind: "feature", key })}
                    >
                      Change
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nothing yet. Add what people should be able to do with it.</p>
            )}
          </section>
        </div>
      )}

      {tab === "questions" && (
        <div key="questions" className="idea-main">
          <header className="checks-head">
            <h1>What's still open</h1>
            <p>
              <Lines
                of={[
                  "Answer what you can.",
                  "Your agent will ask about the rest before it writes.",
                ]}
              />
            </p>
          </header>
          {questions.length > 0 ? (
            <>
              <IdeaQuestions
                key={round}
                questions={questions}
                answers={answers}
                onAnswer={(ask, a) => change({ answers: withAnswer(answers, ask, a) })}
                onDone={() => onTab("files")}
              />
              <div className="idea-again">
                <button
                  type="button"
                  className="btn"
                  disabled={!changed && !busy}
                  onClick={busy ? onStop : onShape}
                >
                  {busy ? "Stop" : "Update the idea"}
                </button>
                {error ? (
                  <span className="start-hint is-error" role="alert">
                    {error}
                  </span>
                ) : (
                  <span className="muted" role="status">
                    {busy
                      ? "Giving your idea form again, with your answers."
                      : changed
                        ? "Draws the parts and files again with your answers. The prompt already has them."
                        : "Your answers go into the prompt as you give them."}
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className="muted">Nothing. Your agent has what it needs to start.</p>
          )}
        </div>
      )}

      {tab === "files" && (
        <div key="files" className="idea-main">
          <header className="checks-head">
            <h1>The files to write</h1>
            <p>
              <Lines
                of={[
                  "Tick the docs you want your agent to write.",
                  "A few that stay true are better than many that don't.",
                ]}
              />
            </p>
          </header>
          <IdeaFiles
            files={form.files}
            picked={picked}
            onPick={(path, on) => change({ choices: { ...choices, [path]: on } })}
          />
        </div>
      )}

      {tab === "ask" && (
        <div key="ask" className="idea-main">
          <IdeaAsk
            text={text}
            form={read}
            edits={edits}
            onEdits={(next) => change({ edits: next })}
            turns={turns}
            onAsk={(q) => void ask(q)}
            asking={asking.busy ? question : null}
            error={asking.error}
            onStop={asking.stop}
          />
        </div>
      )}

      {(beside || tab === "prompt") && (
        <aside className="idea-prompt" aria-labelledby="idea-prompt-title">
          <header>
            <div>
              <h2 id="idea-prompt-title">Prompt for your agent</h2>
              <p>
                {picked.length ? `Writes ${count}` : "Pick a file to write"}
                {picked.length > 0 && open > 0 && `, asks ${open} first`}
              </p>
            </div>
            <CopyButton text={prompt} disabled={!picked.length} />
          </header>
          <PromptText text={picked.length ? prompt : ""} />
          <footer>
            <p>
              {" "}
              <Lines
                of={[
                  "Paste it into your coding agent, in an empty folder.",
                  hosted ? "Then push the files to GitHub." : "Then see the project it wrote.",
                ]}
              />
            </p>
            <button type="button" className="btn" onClick={onOpen}>
              {hosted ? "Open the repo" : "Open the folder"}
            </button>
          </footer>
        </aside>
      )}

      {/*
       * Without room for the prompt beside the rest, copying it is still in reach. Not over an
       * answer, whose buttons it would cover; the prompt is the next tab there.
       */}
      {!beside && tab !== "prompt" && tab !== "ask" && (
        <div className="idea-copybar glass">
          <span>{picked.length ? `Prompt for ${count}` : "Pick a file to write"}</span>
          <CopyButton text={prompt} disabled={!picked.length} />
        </div>
      )}
      <EditIdea
        editing={editing}
        form={read}
        edits={edits}
        onEdits={(next) => change({ edits: next })}
        onClose={() => setEditing(null)}
      />
    </main>
  );
}

/**
 * The prompt, which follows what is picked and answered across the page: it moves to what
 * changed and marks it for a moment, so a click on the left is seen on the right.
 */
function PromptText({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  const last = useRef(text);
  const [fresh, setFresh] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const before = last.current;
    last.current = text;
    const el = box.current;
    if (!el || !before || !text || before === text) return;
    const change = promptChange(before, text);
    setFresh(change.fresh);
    const line = el.children[change.at] as HTMLElement | undefined;
    if (line)
      el.scrollTo({
        top: line.offsetTop - el.clientHeight / 4,
        behavior: reduceMotion() ? "auto" : "smooth",
      });
    const t = setTimeout(() => setFresh(new Set()), 1800);
    return () => clearTimeout(t);
  }, [text]);
  return (
    <pre ref={box} tabIndex={0} aria-label="The prompt">
      {text.split("\n").map((line, i) => (
        <span key={i} className={cx("idea-line", fresh.has(i) && "is-new")}>
          {line + "\n"}
        </span>
      ))}
    </pre>
  );
}

/** Keeps one width through "Copied", so nothing beside it moves. */
function CopyButton({ text, disabled }: { text: string; disabled: boolean }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  useLayoutEffect(() => setState("ready"), [text]);
  useEffect(() => {
    if (state === "ready") return;
    const t = setTimeout(() => setState("ready"), 2400);
    return () => clearTimeout(t);
  }, [state]);
  const copy = () =>
    (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"))).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  return (
    <button
      type="button"
      className="btn btn-ink idea-copy"
      disabled={disabled}
      onClick={() => void copy()}
    >
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : "Copy prompt"}
      </span>
    </button>
  );
}
