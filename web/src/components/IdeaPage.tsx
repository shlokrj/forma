import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AmroName } from "./AmroName";
import { Swap } from "./Swap";
import { CopyLabel, useCopy } from "./Copy";
import { buildPrompt } from "../../../src/idea/brief";
import { ConnectAgent } from "./ConnectAgent";
import { applyEdits, hasEdits, keyed, NO_EDITS, withEdit } from "../../../src/idea/edits";
import {
  askIdea,
  fetchConnect,
  openProject,
  type IdeaFeature,
  type IdeaForm,
  type ScanPayload,
} from "../api";
import { useFolderProgress } from "../folderProgress";
import {
  answerTo,
  draftName,
  loadDrafts,
  keepUnsent,
  MAX_TURNS,
  pickedFiles,
  questionsToShow,
  rememberLastIdea,
  shelveChat,
  saveDraft,
  settled,
  signature,
  withAnswer,
  withFolderAnswers,
  type IdeaDraft,
} from "../ideaDraft";
import { useMedia } from "../narrow";
import { HOME_HASH, ideaHash, type IdeaTab } from "../route";
import { useRequest, useShaping } from "../shaping";
import { useStored } from "../stored";
import { useHosted } from "../useHosted";
import { onTwice } from "../twice";
import { withTransition } from "../transition";
import { promptChange } from "../promptDiff";
import { cx } from "./DocMapView";
import { EditIdea, type Editing } from "./EditIdea";
import { IdeaAmro } from "./IdeaAmro";
import { IdeaAsk } from "./IdeaAsk";
import type { PageChat } from "./AmroPage";
import { IdeaFiles } from "./IdeaFiles";
import { IdeaMap } from "./IdeaMap";
import { IdeaQuestions } from "./IdeaQuestions";
import { Lines } from "./Lines";
import { type Door, StartDialog } from "./StartDialog";
import { Settings } from "./Settings";
import { isTyping } from "./Shortcuts";
import { BackTo, shortRepo, SiteBar, SiteFoot } from "./SiteBar";
import { EditWords } from "./StartIdea";
import { EmptyMark, Icon } from "./Icon";
import { Tabs, type TabItem } from "./Tabs";
import { reduceMotion } from "../look";

/** What ⌘Z steps through: not the words and answers, whose fields have an undo of their own. */
type ByHand = Pick<IdeaDraft, "edits" | "choices">;
const byHand = ({ edits, choices }: IdeaDraft): ByHand => ({ edits, choices });
const MAX_UNDO = 50;

/** Narrower than this the prompt has no room beside the rest, and is a tab of its own. */
const BESIDE = "(min-width: 1101px)";

interface Props {
  show: IdeaTab;
  /** The project that is open behind this page, if one is. */
  project: string | null;
  onOpened: (scan: ScanPayload) => void;
}

/** An idea given form: what it is made of, what is open, and a prompt that gets its docs written. */
export function IdeaPage({ id, ...props }: Props & { id: string }) {
  const draft = useStored(loadDrafts).find((d) => d.id === id);
  const form = draft?.form;
  // Deleted, or never given form: back to where one is written, with its words if it has any.
  useEffect(() => {
    if (form) return;
    if (draft) keepUnsent(draft.text);
    location.replace(HOME_HASH);
  }, [draft, form]);
  return draft && form ? <Idea start={{ ...draft, form }} {...props} /> : null;
}

type ShapedDraft = IdeaDraft & { form: IdeaForm };

/** Whether this tab has not opened the idea before, so its Amro starts a new chat. */
const firstVisit = (id: string) => {
  try {
    const seen: string[] = JSON.parse(sessionStorage.getItem("forma.ideaChats") ?? "[]");
    if (seen.includes(id)) return false;
    sessionStorage.setItem("forma.ideaChats", JSON.stringify([...seen, id]));
    return true;
  } catch {
    return false;
  }
};

/** Under an idea's name in the bar, as a project has its counts there: "3 features, 6 parts". */
const ideaDetail = (form: IdeaForm) => {
  const n = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
  return `${n(form.features.length, "feature")}, ${n(form.parts.length, "part")}`;
};

function Idea({ start, show, project, onOpened }: Props & { start: ShapedDraft }) {
  const [draft, setDraft] = useState(start);
  const [writing, setWriting] = useState(false);
  const { busy, error, run, stop, clear } = useShaping();
  const [starting, setStarting] = useState<Door | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const beside = useMedia(BESIDE);
  const [picked, setPicked] = useState(show);
  const tab = beside && picked === "prompt" ? "overview" : picked;

  useEffect(() => {
    saveDraft(draft);
    rememberLastIdea(draft.id);
    history.replaceState(null, "", ideaHash(draft.id, picked));
  }, [draft, picked]);

  /** Each tab is a step back for the browser, as a project's views are. */
  const go = useCallback((to: IdeaTab) => {
    history.pushState(null, "", location.hash);
    // A crossfade, in which Amro flies from the corner to its page and back (decision 030).
    withTransition(() => setPicked(to));
    page.current?.scrollTo(0, 0);
  }, []);

  // What was changed by hand, to step back through and forward again.
  const past = useRef<ByHand[]>([]);
  const future = useRef<ByHand[]>([]);
  const change = (next: Partial<ShapedDraft>) => {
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

  const shape = async (text = draft.text) => {
    const { answers } = draft;
    const form = await run(text, settled(answers));
    if (!form) return;
    withTransition(() => {
      change({ text, form, shapedFrom: signature(text, answers) });
      setWriting(false);
    });
  };

  const { form } = draft;
  const tabs = useMemo((): TabItem<IdeaTab>[] => {
    const open = questionsToShow(form, draft.answers).filter(
      (q) => !answerTo(draft.answers, q.ask).trim(),
    ).length;
    return [
      {
        id: "overview",
        label: "Overview",
        icon: "overview",
        about: "What it is, its parts and what it does",
      },
      {
        id: "questions",
        label: "Questions",
        icon: "question",
        about: "What is still open",
        count: open,
      },
      {
        id: "files",
        label: "Files",
        icon: "doc",
        about: "The docs your agent will write",
        count: pickedFiles(form, draft.choices).length,
      },
      {
        id: "ask",
        label: "Amro",
        icon: "ask",
        about: "Ask Amro about your idea, and add what it suggests",
      },
      ...(beside
        ? []
        : [
            {
              id: "prompt" as const,
              label: "Prompt",
              icon: "send",
              about: "What to give your agent",
            },
          ]),
    ].map((t, i) => ({ ...t, digit: i + 1 })) as TabItem<IdeaTab>[];
  }, [form, draft.answers, draft.choices, beside]);

  const steps = useRef({ undo, redo });
  steps.current = { undo, redo };
  // The number keys open the tabs, as they do in a project.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() !== "z") return;
        e.preventDefault();
        if (e.shiftKey) steps.current.redo();
        else steps.current.undo();
        return;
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
        crumb={draftName(draft)}
        crumbDetail={ideaDetail(applyEdits(form, draft.edits))}
        crumbTitle="All your ideas, or a new one"
        onCrumb={() => setStarting("idea")}
        tabs={
          <Tabs label="This idea" tabs={tabs} current={tab} onPick={(to) => to !== tab && go(to)} />
        }
      >
        {project && (
          <BackTo label={shortRepo(project)} href="#/overview" title={`Back to ${project}`} />
        )}
        <Settings of="idea" />
      </SiteBar>
      <EditWords
        open={writing}
        text={draft.text}
        onShape={(text) => void shape(text)}
        onClose={() => setWriting(false)}
        busy={busy}
        onStop={stop}
        error={error}
      />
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
        onEdit={() => {
          clear();
          setWriting(true);
        }}
        onShape={() => void shape()}
        onOpen={() => setStarting("project")}
        onOpenFolder={(folder) =>
          void openProject(folder).then(onOpened, () => setStarting("project"))
        }
      />
      <SiteFoot />
      <StartDialog
        open={starting !== null}
        door={starting ?? "idea"}
        idea={draft.id}
        onClose={() => setStarting(null)}
        onOpened={(scan) => {
          setStarting(null);
          onOpened(scan);
        }}
      />
    </div>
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
  onOpenFolder,
}: {
  draft: ShapedDraft;
  /** As Forma read it; what is shown has the user's own changes on it. */
  form: IdeaForm;
  tab: IdeaTab;
  /** Whether the prompt stands beside every tab. */
  beside: boolean;
  onTab: (tab: IdeaTab) => void;
  change: (next: Partial<ShapedDraft>) => void;
  undo: () => void;
  error: string | null;
  busy: boolean;
  onStop: () => void;
  onEdit: () => void;
  onShape: () => void;
  onOpen: () => void;
  /** Opens the folder the idea was started in as a project. */
  onOpenFolder: (folder: string) => void;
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
          files: form.files
            .filter((f) => picked.includes(f.path))
            .map((f) => ({ path: f.path, why: f.why })),
          rules: (form.rules ?? []).map((r) => ({ file: r.file, text: r.text })),
          open: form.questions
            .filter((x) => !answerTo(answers, x.ask).trim())
            .map((x) => ({ ask: x.ask, options: x.options })),
        },
        signal,
      ),
    );
    if (turn) change({ turns: [...turns, turn].slice(-MAX_TURNS) });
  };
  const chats: PageChat[] = [
    ...(turns.length
      ? [
          {
            id: "current",
            first: turns[0]?.question ?? "",
            count: turns.length,
            at: Date.now(),
            current: true,
          },
        ]
      : []),
    ...(draft.chats ?? []).map((c, i) => ({
      id: String(i),
      first: c.turns[0]?.question ?? "",
      count: c.turns.length,
      at: c.at,
      current: false,
    })),
  ];
  // Each visit starts a new chat: what was asked before is put with the earlier ones.
  const visited = useRef(false);
  useEffect(() => {
    if (visited.current) return;
    visited.current = true;
    if (firstVisit(draft.id) && turns.length) change(shelveChat(draft));
  });
  const hosted = useHosted();
  const [connecting, setConnecting] = useState(false);
  // Asked for early, so the lines are there when the dialog opens rather than arriving in it.
  useEffect(() => {
    if (hosted !== null) void fetchConnect().catch(() => undefined);
  }, [hosted]);
  // The live loop: the folder it was started in, as the agent writes there (decision 045).
  const { folder } = draft;
  const { progress, gone } = useFolderProgress(folder, hosted === false);
  const following = Boolean(folder) && hosted === false && !gone;
  useEffect(() => {
    if (!progress) return;
    const next = withFolderAnswers(answers, progress.answers);
    if (next !== answers) change({ answers: next });
  }, [progress, answers, change]);
  const where = folder?.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  const done = progress?.check.done ?? 0;
  const total = progress?.check.total ?? 0;
  const finished = following && total > 0 && done === total;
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
          {/* The same hero as a project's overview: the name, what it is, its figures and what
              to do next, open on the page, with the map below as the one thing in color. */}
          <header className="home-intro idea-hero">
            <h1
              {...onTwice(
                () => setEditing({ kind: "name" }),
                form.name ? "Double-click to rename it" : "Double-click to name it",
              )}
            >
              {form.name ?? "Your idea, so far"}
            </h1>
            <p className="home-lede" {...onTwice(onEdit, "Double-click to edit the idea")}>
              {form.summary}
            </p>
            <dl className="home-figures idea-figures">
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
                  {questions.length - open}
                  <span className="idea-figure-of"> of {questions.length}</span>
                </dd>
              </div>
              <div>
                <dt>Files to write</dt>
                <dd>{picked.length}</dd>
              </div>
            </dl>
            <div className="home-actions">
              <button
                type="button"
                className="btn btn-ink btn-lg"
                onClick={() => onTab(open ? "questions" : "files")}
              >
                <Icon name={open ? "question" : "doc"} />
                {open
                  ? `Answer ${open} ${open === 1 ? "question" : "questions"}`
                  : "Pick the files"}
              </button>
              <button type="button" className="btn btn-lg" onClick={onEdit}>
                <Icon name="pencil" />
                Edit the idea
              </button>
              <button
                type="button"
                className="btn btn-lg"
                onClick={() => setEditing({ kind: "name" })}
              >
                <Icon name="rename" />
                {rename}
              </button>
              {hasEdits(edits) && (
                <button
                  type="button"
                  className="link-btn appear"
                  onClick={() => change({ edits: NO_EDITS })}
                >
                  Undo your changes
                </button>
              )}
            </div>
            <p className="home-stack">
              {form.by ? (
                <span title={`${form.by.provider}, ${form.by.model}`}>
                  Read by <AmroName />.
                </span>
              ) : (
                `Read by Forma's own rules, which go only by the words you used.${
                  form.note ? ` ${form.note}` : ""
                }`
              )}
            </p>
          </header>

          <section className="ws-section">
            <div className="idea-section-head">
              <h2>
                <Icon name="parts" size={20} />
                What it's made of
              </h2>
              <button
                type="button"
                className="btn"
                onClick={() => setEditing({ kind: "part", key: null })}
              >
                <Icon name="plus" />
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
              {...(following && {
                drawn: progress?.drawn.parts ?? null,
                more: progress?.drawn.more.parts ?? [],
              })}
            />
          </section>

          <section className="ws-section">
            <div className="idea-section-head">
              <h2>
                <Icon name="features" size={20} />
                What it does
              </h2>
              <div>
                <button type="button" className="btn" onClick={() => onTab("ask")}>
                  <Icon name="idea" />
                  See suggestions
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditing({ kind: "feature", key: null })}
                >
                  <Icon name="plus" />
                  Add a feature
                </button>
              </div>
            </div>
            {form.features.length > 0 ? (
              <FeatureList
                features={keyed(read.features, edits.features)}
                onChange={(key) => setEditing({ kind: "feature", key })}
                onPlace={(key, item, later) =>
                  change({
                    edits: {
                      ...edits,
                      features: withEdit(edits.features, key, {
                        name: item.name,
                        what: item.what,
                        ...(later && { later: true }),
                      }),
                    },
                  })
                }
                landed={
                  following && progress
                    ? (name) => Boolean(progress.drawn.features.find((f) => f.name === name)?.in)
                    : undefined
                }
              />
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
                  <Swap options={["Update the idea", "Stop"]} shown={busy ? 1 : 0} />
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
            <div className="idea-none">
              <EmptyMark name="check" />
              <p className="muted">Nothing. Your agent has what it needs to start.</p>
            </div>
          )}
        </div>
      )}

      {tab === "files" && (
        <div key="files" className="idea-main">
          <header className="checks-head">
            <h1>The files to write</h1>
            <p>
              <Lines
                of={
                  following
                    ? [
                        `Your agent is writing them in ${where}.`,
                        progress ? `${done} of ${total} written as asked.` : "Reading the folder…",
                      ]
                    : [
                        "Tick the docs you want your agent to write.",
                        "A few that stay true are better than many that don't.",
                      ]
                }
              />
            </p>
          </header>
          <IdeaFiles
            files={form.files}
            picked={picked}
            onPick={(path, on) => change({ choices: { ...choices, [path]: on } })}
            check={following ? (progress?.check ?? null) : undefined}
          />
        </div>
      )}

      <IdeaAmro
        tab={tab}
        turns={turns}
        asking={asking.busy ? question : null}
        busy={asking.busy}
        error={asking.error}
        onAsk={(q) => void ask(q)}
        onTab={onTab}
      />
      {tab === "ask" && (
        <div key="ask" className="idea-main">
          <IdeaAsk
            text={text}
            form={read}
            edits={edits}
            onEdits={(next) => change({ edits: next })}
            answers={answers}
            onAnswer={(ask, answer) => change({ answers: withAnswer(answers, ask, answer) })}
            turns={turns}
            onAsk={(q) => void ask(q)}
            asking={asking.busy ? question : null}
            error={asking.error}
            onStop={asking.stop}
            chats={chats}
            onNewChat={() => change(shelveChat(draft))}
            onOpenChat={(id) => {
              const chat = draft.chats?.[Number(id)];
              if (chat) change(shelveChat(draft, chat));
            }}
            open={questionsToShow(read, answers).filter((q) => !answerTo(answers, q.ask).trim())}
            changed={changed}
            shaping={busy}
            onShape={onShape}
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
                of={
                  following
                    ? [
                        `Your agent is writing in ${where}.`,
                        !progress
                          ? "Reading the folder…"
                          : finished
                            ? "Every file is written."
                            : `${done} of ${total} written so far.`,
                      ]
                    : gone
                      ? [`The idea isn't in ${where} any more.`, "Start it in a folder again."]
                      : [
                          "Paste it into your coding agent, in an empty folder.",
                          hosted
                            ? "Then push the files to GitHub."
                            : "Then see the project it wrote.",
                        ]
                }
              />
            </p>
            <button type="button" className="btn" onClick={() => setConnecting(true)}>
              <Icon name="plug" />
              Connect your agent
            </button>
            <button
              type="button"
              className={cx("btn", finished && "btn-ink")}
              onClick={() => (following && folder ? onOpenFolder(folder) : onOpen())}
            >
              <Icon name="folder" />
              {hosted ? "Open the repo" : "Open the folder"}
            </button>
          </footer>
        </aside>
      )}
      <ConnectAgent
        open={connecting}
        onClose={() => setConnecting(false)}
        idea={{ text, form: read, answers: settled(answers), choices, edits }}
        hosted={hosted !== false}
        {...(folder && !gone ? { folder } : {})}
        onStarted={(root) => change({ folder: root })}
      />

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
  const [state, copy] = useCopy(text);
  return (
    <button type="button" className="btn btn-ink idea-copy" disabled={disabled} onClick={copy}>
      <Icon name="copy" />
      <CopyLabel label="Copy prompt" state={state} />
    </button>
  );
}

type KeyedFeature = { key: string; item: IdeaFeature };

/**
 * What the idea does, each placed in the first version or left for later (phase 9). With anything
 * left for later the two are listed apart, and the prompt asks for a roadmap that keeps them so.
 */
function FeatureList({
  features,
  onChange,
  onPlace,
  landed,
}: {
  features: KeyedFeature[];
  onChange: (key: string) => void;
  onPlace: (key: string, item: IdeaFeature, later: boolean) => void;
  /** Following a folder: whether the docs have it yet. */
  landed?: (name: string) => boolean;
}) {
  const later = features.filter((f) => f.item.later);
  const groups = later.length
    ? [
        { title: "First version", items: features.filter((f) => !f.item.later) },
        { title: "Later", items: later },
      ]
    : [{ title: null, items: features }];
  return groups.map((g) => (
    <div key={g.title ?? "all"} className="idea-features">
      {g.title && (
        <h3
          className="idea-features-title"
          style={{ viewTransitionName: g.title === "Later" ? "features-later" : "features-first" }}
        >
          {g.title} <span className="muted">{g.items.length}</span>
        </h3>
      )}
      {g.items.length ? (
        <ul className="req-list">
          {g.items.map(({ key, item }) => (
            <li
              key={key}
              className="idea-row"
              // Its own name, so it glides to the other group when it moves there.
              style={{ viewTransitionName: `feature-${key.replace(/[^\w-]/g, "-")}` }}
              {...onTwice(() => onChange(key), "Double-click to change it")}
            >
              <strong>{item.name}</strong>
              <span>
                {item.what}
                {landed && (
                  <span className="idea-landed">
                    {landed(item.name) ? " In the docs." : " Not in the docs yet."}
                  </span>
                )}
              </span>
              <span className="idea-row-acts">
                <button
                  type="button"
                  className="link-btn"
                  aria-label={
                    item.later
                      ? `Bring ${item.name} into the first version`
                      : `Leave ${item.name} for later`
                  }
                  onClick={() => withTransition(() => onPlace(key, item, !item.later))}
                >
                  {item.later ? "First version" : "Later"}
                </button>
                <button
                  type="button"
                  className="link-btn"
                  aria-label={`Change ${item.name}`}
                  onClick={() => onChange(key)}
                >
                  Change
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing yet. Bring a feature in from Later.</p>
      )}
    </div>
  ));
}
