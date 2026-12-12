import { useEffect, useRef, useState } from "react";
import { MAX_IDEA } from "../../../src/idea/types";
import { fetchInfo, type ScanPayload } from "../api";
import { draftName, loadDrafts, newDraft, saveDraft, signature } from "../ideaDraft";
import { ideaHash } from "../route";
import { useShaping } from "../shaping";
import { cx, reduceMotion } from "./DocMapView";
import { CloseScene } from "./CloseScene";
import { FormScene } from "./FormScene";
import { EXAMPLES } from "./IdeaPage";
import { OpenForm, recentProjects, shortName } from "./OpenProject";
import { Lines } from "./Lines";
import { Showcase } from "./Showcase";
import { Busy } from "./Busy";
import { SiteBar, SiteFoot } from "./SiteBar";
import { sourceName } from "./TopBar";

/** Forma's own repo, for someone with nothing of their own to open yet. */
const SAMPLE = "github.com/shlokrj/forma";

type Door = "idea" | "project";
const DOORS: { id: Door; label: string }[] = [
  { id: "idea", label: "I have an idea" },
  { id: "project", label: "I have a project" },
];

/** Forma's front door: the two ways in, and what it does as you scroll. The name leads here. */
export function HomePage({
  scan,
  onOpened,
}: {
  scan: ScanPayload | null;
  onOpened: (scan: ScanPayload) => void;
}) {
  const [door, setDoor] = useState<Door>("idea");
  const [sample, setSample] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const current = useCurrent(scan);

  /** Back up to the box, with one way in open and ready to type in. */
  const begin = (to: Door, open?: string) => {
    setDoor(to);
    if (open) setSample(open);
    page.current?.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
    if (open) return;
    // The box can only take the cursor once it is back in sight.
    const until = Date.now() + 2500;
    const focus = () => {
      const el = document.getElementById(to === "idea" ? "front-idea" : "open-input");
      el?.focus({ preventScroll: true });
      if (document.activeElement !== el && Date.now() < until) setTimeout(focus, 80);
    };
    focus();
  };

  return (
    <div className="site front-page" ref={page}>
      <SiteBar>
        {current && (
          <a className="btn site-back" href="#/overview">
            <span>Back to {current}</span>
          </a>
        )}
      </SiteBar>
      <main className="front">
        <FormScene>
          <h1>
            <Lines of={["From an idea", "to a project you understand"]} />
          </h1>
          <p className="front-lede">
            <Lines
              of={[
                "Write down what you want to make, or open a repo.",
                "Forma shows you the shape of it.",
              ]}
            />
          </p>
          <div className="front-start">
            <div className="front-doors" role="group" aria-label="Where to start">
              <span className={cx("front-doors-pill", door === "project" && "is-right")} />
              {DOORS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={door === d.id}
                  onClick={() => setDoor(d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>
            {/* Both are always laid out, so the box is one size whichever is open. */}
            <div className="front-panels">
              <div className={cx("front-panel", door === "idea" && "is-open")}>
                <IdeaDoor />
              </div>
              <div className={cx("front-panel", door === "project" && "is-open")}>
                <OpenForm onOpened={onOpened} start={sample} recentMax={2} />
              </div>
            </div>
          </div>
        </FormScene>
        <Showcase />
        <CloseScene
          onIdea={() => begin("idea")}
          onProject={() => begin("project")}
          onSample={() => begin("project", SAMPLE)}
        />
      </main>
      <SiteFoot />
    </div>
  );
}

/**
 * The open project's name, when it is yours to go back to. A hosted Forma has one project open for
 * everyone, so there it is only offered to someone who opened it in this browser.
 */
function useCurrent(scan: ScanPayload | null): string | null {
  const [hosted, setHosted] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void fetchInfo().then((i) => live && setHosted(i.hosted));
    return () => {
      live = false;
    };
  }, []);
  if (!scan || hosted === null) return null;
  const { name } = sourceName(scan);
  const mine = recentProjects().some(
    (r) => shortName(r).split(" at ")[0]!.toLowerCase() === name.toLowerCase(),
  );
  return hosted && !mine ? null : name;
}

/** Write an idea here and it is given form in the same box, then opened. */
function IdeaDoor() {
  const [text, setText] = useState("");
  const [ideas] = useState(() => loadDrafts().slice(0, 2));
  const box = useRef<HTMLTextAreaElement>(null);
  const enough = text.trim().split(/\s+/).length >= 3;
  const { busy, error, run, stop } = useShaping();
  const start = async () => {
    if (!enough) return;
    const form = await run(text, []);
    if (!form) return;
    const draft = { ...newDraft(text), form, shapedFrom: signature(text, []) };
    saveDraft(draft);
    location.hash = ideaHash(draft.id);
  };
  if (busy)
    return (
      <Busy title="Giving your idea form" onStop={stop}>
        <p className="idea-quote">{text}</p>
      </Busy>
    );
  return (
    <>
      <form
        className="idea-box"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <label htmlFor="front-idea" className="sr-only">
          Your idea
        </label>
        <textarea
          id="front-idea"
          ref={box}
          value={text}
          maxLength={MAX_IDEA}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void start();
            }
          }}
          placeholder="An app for… People can… It should never…"
        />
        <div className="idea-box-foot">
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
      {ideas.length > 0 ? (
        <div className="open-recent">
          <h3>Your ideas</h3>
          <ul>
            {ideas.map((d) => (
              <li key={d.id}>
                <a className="open-recent-item front-idea" href={ideaHash(d.id)}>
                  <span className="open-recent-name">{draftName(d)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="idea-examples">
          <span className="muted">Try one</span>
          {EXAMPLES.map((e) => (
            <button
              key={e.label}
              type="button"
              className="idea-chip"
              onClick={() => {
                setText(e.text);
                box.current?.focus();
              }}
            >
              {e.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
