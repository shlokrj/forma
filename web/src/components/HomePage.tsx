import { useEffect, useRef, useState } from "react";
import { MAX_IDEA } from "../../../src/idea/types";
import { fetchInfo, type ScanPayload } from "../api";
import { draftName, draftNote, loadDrafts, newDraft, saveDraft, signature } from "../ideaDraft";
import { ideaHash } from "../route";
import { useShaping } from "../shaping";
import { cx, reduceMotion } from "./DocMapView";
import { CloseScene } from "./CloseScene";
import { FormScene } from "./FormScene";
import { enoughWords, EXAMPLES } from "./IdeaPage";
import { isGithub, OpenDialog, OpenForm, recentProjects, SAMPLE, shortName } from "./OpenProject";
import { IdeasDialog } from "./IdeasDialog";
import { Lines } from "./Lines";
import { Showcase } from "./Showcase";
import { StartBox, StartList } from "./StartBox";
import { Busy } from "./Busy";
import { SiteBar, SiteFoot } from "./SiteBar";
import { sourceName } from "./TopBar";

type Door = "idea" | "project";
const DOORS: { id: Door; label: string }[] = [
  { id: "idea", label: "I have an idea" },
  { id: "project", label: "I have a project" },
];

/** Put the cursor in one side's field, as soon as that side is in sight and can take it. */
function focusDoor(door: Door) {
  const until = Date.now() + 2500;
  const focus = () => {
    const el = document.getElementById(door === "idea" ? "front-idea" : "open-input");
    el?.focus({ preventScroll: true });
    if (document.activeElement !== el && Date.now() < until) setTimeout(focus, 80);
  };
  focus();
}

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
  const [link, setLink] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const current = useCurrent(scan);

  /** Back up to the box, with one way in open and ready to type in. */
  const begin = (to: Door, open?: string) => {
    setDoor(to);
    if (open) setSample(open);
    page.current?.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
    if (open) return;
    focusDoor(to);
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
                <IdeaDoor
                  onLink={(link) => {
                    setDoor("project");
                    setLink(link);
                    focusDoor("project");
                  }}
                />
              </div>
              <div className={cx("front-panel", door === "project" && "is-open")}>
                <OpenForm
                  onOpened={onOpened}
                  start={sample}
                  fill={link}
                  rows={LINES}
                  onAll={() => setOpening(true)}
                />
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
      <OpenDialog open={opening} onClose={() => setOpening(false)} onOpened={onOpened} />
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

/** Only a link, with nothing said about it. */
const isRepo = (text: string) => isGithub(text.trim()) && !/\s/.test(text.trim());

/** Lines listed under each card: always this many, so the box is one size for everyone. */
const LINES = 2;

/** Write an idea here and it is given form in the same box, then opened. */
function IdeaDoor({ onLink }: { onLink: (link: string) => void }) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(loadDrafts);
  const ideas = all.slice(0, LINES);
  const [listing, setListing] = useState(false);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const { busy, error, run, stop } = useShaping();
  const start = async () => {
    const form = await run(text, []);
    if (!form) return;
    const draft = { ...newDraft(text), form, shapedFrom: signature(text, []) };
    saveDraft(draft);
    location.hash = ideaHash(draft.id);
  };
  return (
    <>
      <StartBox
        id="front-idea"
        label="Your idea"
        lines
        value={text}
        maxLength={MAX_IDEA}
        // A link to a repo is a project: it goes on the other side, ready to open.
        onChange={(next) => (isRepo(next) ? onLink(next.trim()) : setText(next))}
        onSubmit={() => void start()}
        placeholder="An app for… People can… It should never…"
        field={field}
        hint="A sentence or two is enough."
        error={error}
        action="Give it form"
        ready={enoughWords(text)}
        busy={busy && <Busy title="Giving your idea form" note={text} onStop={stop} />}
      >
        <StartList
          title={ideas.length ? "Your ideas" : "Or try one"}
          {...(all.length > ideas.length && {
            all: { count: all.length, go: () => setListing(true) },
          })}
          items={[
            ...ideas.map((d) => ({
              key: d.id,
              name: draftName(d),
              note: draftNote(d),
              go: ideaHash(d.id),
            })),
            ...EXAMPLES.slice(0, LINES - ideas.length).map((e) => ({
              key: e.label,
              name: e.label,
              note: "An example",
              go: () => {
                setText(e.text);
                field.current?.focus();
              },
            })),
          ]}
        />
      </StartBox>
      <IdeasDialog
        open={listing}
        onClose={() => setListing(false)}
        onDeleted={() => setAll(loadDrafts())}
      />
    </>
  );
}
