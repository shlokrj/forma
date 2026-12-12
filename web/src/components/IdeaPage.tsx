import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildPrompt } from "../../../src/idea/brief";
import { applyEdits, hasEdits, keyed, NO_EDITS } from "../../../src/idea/edits";
import { MAX_ANSWER, MAX_IDEA } from "../../../src/idea/types";
import {
  fetchAgentStatus,
  fetchInfo,
  shapeIdea,
  type AgentStatus,
  type IdeaFile,
  type IdeaForm,
  type ScanPayload,
} from "../api";
import {
  answerTo,
  draftName,
  loadDrafts,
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
import { KIND_SWATCH, swatchFill } from "../kinds";
import { HOME_HASH, IDEA_HASH, ideaHash } from "../route";
import { withTransition } from "../transition";
import { promptChange } from "../promptDiff";
import { cx, reduceMotion } from "./DocMapView";
import { EditIdea, type Editing } from "./EditIdea";
import { IdeaMap } from "./IdeaMap";
import { LogoMark } from "./Logo";
import { OpenDialog } from "./OpenProject";
import { SiteBar, SiteFoot } from "./SiteBar";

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

/** An idea given form: what it is made of, what is open, and a prompt that gets its docs written. */
export function IdeaPage({
  id,
  go,
  project,
  onOpened,
}: {
  /** One begun before; a new one without it. */
  id: string | null;
  /** Give it form on arrival: it was written on the home page. */
  go: boolean;
  /** The project that is open behind this page, if one is. */
  project: string | null;
  onOpened: (scan: ScanPayload) => void;
}) {
  const [draft, setDraft] = useState<IdeaDraft>(
    () => loadDrafts().find((d) => d.id === id) ?? newDraft(),
  );
  const [writing, setWriting] = useState(!draft.form);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const request = useRef<AbortController | null>(null);
  const page = useRef<HTMLDivElement>(null);

  // The address names the idea once there is one, so a reload or a link from home finds it again.
  useEffect(() => {
    saveDraft(draft);
    history.replaceState(null, "", draft.text.trim() ? ideaHash(draft.id) : IDEA_HASH);
  }, [draft]);

  const change = (next: Partial<IdeaDraft>) => setDraft((d) => ({ ...d, ...next }));

  const shape = async () => {
    const { text, answers } = draft;
    if (busy || !text.trim()) return;
    const stop = new AbortController();
    request.current = stop;
    withTransition(() => {
      setBusy(true);
      setError(null);
    });
    try {
      const form = await shapeIdea(text, settled(answers), stop.signal);
      withTransition(() => {
        change({ form, shapedFrom: signature(text, answers) });
        setBusy(false);
        setWriting(false);
        page.current?.scrollTo(0, 0);
      });
    } catch (err) {
      const stopped = stop.signal.aborted;
      withTransition(() => {
        setBusy(false);
        if (!stopped) setError((err as Error).message);
      });
    }
  };

  const latest = useRef(shape);
  latest.current = shape;
  const [arriving] = useState(go);
  useEffect(() => {
    if (arriving) void latest.current();
    return () => request.current?.abort();
  }, [arriving]);

  const { form } = draft;
  return (
    <div className="site idea" ref={page}>
      <SiteBar crumb={form ? draftName(draft) : "New idea"}>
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
      </SiteBar>
      {busy ? (
        <Shaping text={draft.text} onStop={() => request.current?.abort()} />
      ) : writing || !form ? (
        <WriteIdea
          text={draft.text}
          onText={(text) => change({ text })}
          onSubmit={() => void shape()}
          error={error}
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
          change={change}
          error={error}
          onEdit={() =>
            withTransition(() => {
              setWriting(true);
              setError(null);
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
}: {
  text: string;
  onText: (text: string) => void;
  onSubmit: () => void;
  onCancel: (() => void) | undefined;
  onDelete: (() => void) | undefined;
  error: string | null;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const [deleting, setDeleting] = useState(false);
  const enough = text.trim().split(/\s+/).length >= 3;
  const left = MAX_IDEA - text.length;
  return (
    <main className="idea-write">
      <h1>What do you want to make?</h1>
      <p className="idea-lede">
        Say it however it comes out. Forma shows what your idea is made of, asks what you haven't
        decided, and gives you a prompt that has your coding agent write the docs to build it from.
      </p>
      <form
        className="idea-box"
        onSubmit={(e) => {
          e.preventDefault();
          if (enough) onSubmit();
        }}
      >
        <label htmlFor="idea-text" className="sr-only">
          Your idea
        </label>
        <textarea
          id="idea-text"
          ref={box}
          value={text}
          maxLength={MAX_IDEA}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && enough) {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder="An app for… People can… It should never…"
        />
        <div className="idea-box-foot">
          <span className="muted">
            {left < 500 ? `${left.toLocaleString()} characters left` : ""}
          </span>
          {onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              Keep it as it was
            </button>
          )}
          <button type="submit" className="btn btn-ink" disabled={!enough}>
            Give it form
          </button>
        </div>
      </form>
      {error && (
        <p className="open-error" role="alert">
          {error}
        </p>
      )}
      <ReaderNote />
      {onDelete ? (
        <p className="idea-examples">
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
        <div className="idea-examples">
          <span className="muted">Try one</span>
          {EXAMPLES.map((e) => (
            <button
              key={e.label}
              type="button"
              className="idea-chip"
              onClick={() => {
                onText(e.text);
                box.current?.focus();
              }}
            >
              {e.label}
            </button>
          ))}
        </div>
      )}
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
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const hosted = useHosted();
  useEffect(() => {
    let live = true;
    fetchAgentStatus().then(
      (s) => live && setStatus(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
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

function Shaping({ text, onStop }: { text: string; onStop: () => void }) {
  return (
    <main className="idea-write idea-shaping" role="status">
      <span className="open-busy-mark" aria-hidden="true">
        <LogoMark size={56} />
      </span>
      <h1>Giving your idea form</h1>
      <p className="idea-quote">{text}</p>
      <p>
        <button type="button" className="btn" onClick={onStop}>
          Stop
        </button>
      </p>
    </main>
  );
}

function Shaped({
  draft,
  form: read,
  change,
  error,
  onEdit,
  onShape,
  onOpen,
}: {
  draft: IdeaDraft;
  /** As Forma read it; what is shown has the user's own changes on it. */
  form: IdeaForm;
  change: (next: Partial<IdeaDraft>) => void;
  error: string | null;
  onEdit: () => void;
  onShape: () => void;
  onOpen: () => void;
}) {
  const { text, answers, choices, edits, shapedFrom } = draft;
  const form = useMemo(() => applyEdits(read, edits), [read, edits]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const hosted = useHosted();
  const picked = useMemo(() => pickedFiles(form, choices), [form, choices]);
  const prompt = useMemo(
    () => buildPrompt({ idea: text, form, picked, answers }),
    [text, form, picked, answers],
  );
  const [questions, setQuestions] = useState(() => questionsToShow(form, answers));
  // Set when the idea is shaped, not as someone types: the list holds still under them.
  const seen = useRef(read);
  if (seen.current !== read) {
    seen.current = read;
    setQuestions(questionsToShow(read, answers));
  }
  const open = questions.filter((q) => !answerTo(answers, q.ask).trim()).length;
  const changed = signature(text, answers) !== shapedFrom;
  const count = `${picked.length} ${picked.length === 1 ? "file" : "files"}`;

  return (
    <main className="idea-shaped">
      <div className="idea-main">
        <section className="idea-head">
          <h1>{form.name ?? "Your idea, so far"}</h1>
          <p className="idea-lede">{form.summary}</p>
          <p className="idea-by">
            <span>
              {form.by
                ? `Read by ${form.by.provider} (${form.by.model}).`
                : `Read by Forma's own rules, which go only by the words you used.${
                    form.note ? ` ${form.note}` : ""
                  }`}
            </span>
          </p>
          {/* A line of its own, so one more on it moves nothing. */}
          <p className="idea-by idea-acts">
            <button type="button" className="link-btn" onClick={onEdit}>
              Edit the idea
            </button>
            <button type="button" className="link-btn" onClick={() => setEditing({ kind: "name" })}>
              {form.name ? "Rename it" : "Name it"}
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
          </p>
        </section>

        <section>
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
          />
        </section>

        <section>
          <div className="idea-section-head">
            <h2>What it does</h2>
            <button
              type="button"
              className="btn"
              onClick={() => setEditing({ kind: "feature", key: null })}
            >
              Add a feature
            </button>
          </div>
          {form.features.length > 0 ? (
            <ul className="idea-features">
              {keyed(read.features, edits.features).map(({ key, item }) => (
                <li key={key}>
                  <strong>{item.name}</strong>
                  {item.what && <span>{item.what}</span>}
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
            <p className="idea-note">Nothing yet. Add what people should be able to do with it.</p>
          )}
        </section>

        {questions.length > 0 && (
          <section>
            <h2>What's still open</h2>
            <p className="idea-note">
              Answer what you can. Your agent will ask about the rest before it writes.
            </p>
            <ol className="idea-questions">
              {questions.map((q) => (
                <Question
                  key={q.ask}
                  {...q}
                  answer={answerTo(answers, q.ask)}
                  onAnswer={(a) => change({ answers: withAnswer(answers, q.ask, a) })}
                />
              ))}
            </ol>
            <div className="idea-again">
              <button type="button" className="btn" disabled={!changed} onClick={onShape}>
                Update the idea
              </button>
              <span className="muted">
                {changed
                  ? "Draws the parts and files again with your answers. The prompt already has them."
                  : "Your answers go into the prompt as you give them."}
              </span>
            </div>
            {error && (
              <p className="open-error" role="alert">
                {error}
              </p>
            )}
          </section>
        )}

        <section>
          <h2>The files to write</h2>
          <p className="idea-note">
            The ones worth having for this idea are ticked. Fewer files that stay true are better
            than many that don't.
          </p>
          <ul className="idea-files">
            {form.files.map((f) => (
              <FileRow
                key={f.path}
                file={f}
                picked={picked.includes(f.path)}
                onPick={(on) => change({ choices: { ...choices, [f.path]: on } })}
              />
            ))}
          </ul>
        </section>
      </div>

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
            Paste it into Claude Code, Cursor or any coding agent, in an empty folder.{" "}
            {hosted
              ? "Once the files are there, push them to GitHub and open the repo here to see your project."
              : "Once the files are there, open the folder here to see your project."}
          </p>
          <button type="button" className="link-btn" onClick={onOpen}>
            {hosted ? "Open the repo" : "Open the folder"}
          </button>
        </footer>
      </aside>

      {/* On a phone the prompt is far down the page; copying it never is. */}
      <div className="idea-copybar glass">
        <span>{picked.length ? `Prompt for ${count}` : "Pick a file to write"}</span>
        <CopyButton text={prompt} disabled={!picked.length} />
      </div>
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

function Question({
  ask,
  why,
  options,
  answer,
  onAnswer,
}: {
  ask: string;
  why: string;
  options: string[];
  answer: string;
  onAnswer: (answer: string) => void;
}) {
  const id = useId();
  return (
    <li className={cx("idea-question", answer.trim() && "is-answered")}>
      <label htmlFor={id}>{ask}</label>
      {why && <p>{why}</p>}
      <div className="idea-answer">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            className="idea-chip"
            aria-pressed={answer === o}
            onClick={() => onAnswer(answer === o ? "" : o)}
          >
            {o}
          </button>
        ))}
        <input
          id={id}
          value={options.includes(answer) ? "" : answer}
          maxLength={MAX_ANSWER}
          onChange={(e) => onAnswer(e.target.value)}
          placeholder={options.length ? "Or say it yourself" : "Your answer"}
          autoComplete="off"
        />
      </div>
    </li>
  );
}

function FileRow({
  file,
  picked,
  onPick,
}: {
  file: IdeaFile;
  picked: boolean;
  onPick: (on: boolean) => void;
}) {
  return (
    <li className={cx("idea-file", picked && "is-picked")}>
      <label>
        <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} />
        <span className="idea-file-path">
          <span
            className="idea-file-dot"
            style={{ background: swatchFill(KIND_SWATCH[file.kind]) }}
            aria-hidden="true"
          />
          {file.path}
        </span>
        <span className="idea-file-why">{file.why}</span>
      </label>
      <details>
        <summary>What it should cover</summary>
        <ul>
          {file.covers.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
    </li>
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
