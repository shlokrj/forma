import { useEffect, useRef, useState } from "react";
import { fetchInfo, type ScanPayload } from "../api";
import { HOME_HASH, placeOf } from "../route";
import { cx, reduceMotion } from "./DocMapView";
import { CloseScene } from "./CloseScene";
import { FormScene } from "./FormScene";
import { OpenDialog, OpenForm, recentProjects, SAMPLE, shortName } from "./OpenProject";
import { IdeaDialog, IdeaForm } from "./StartIdea";
import { Lines } from "./Lines";
import { Showcase } from "./Showcase";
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
    const el = document.getElementById(door === "idea" ? "front-idea" : "front-project");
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
  const [listing, setListing] = useState<Door | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const current = useCurrent(scan);
  // "#/idea" names no idea: an old address for writing one, which is done here now.
  useEffect(() => {
    const settle = () => {
      if (location.hash === HOME_HASH || placeOf(location.hash)?.at !== "home") return;
      history.replaceState(null, "", HOME_HASH);
      focusDoor("idea");
    };
    settle();
    window.addEventListener("hashchange", settle);
    return () => window.removeEventListener("hashchange", settle);
  }, []);
  /** A link to a repo, written as an idea, is put on the other side, ready to open. */
  const toProject = (to: string) => {
    setListing(null);
    setDoor("project");
    setLink(to);
    focusDoor("project");
  };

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
                <IdeaForm
                  id="front-idea"
                  rows={LINES}
                  onLink={toProject}
                  onAll={() => setListing("idea")}
                />
              </div>
              <div className={cx("front-panel", door === "project" && "is-open")}>
                <OpenForm
                  id="front-project"
                  onOpened={onOpened}
                  start={sample}
                  fill={link}
                  rows={LINES}
                  onAll={() => setListing("project")}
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
      <IdeaDialog open={listing === "idea"} onClose={() => setListing(null)} onLink={toProject} />
      <OpenDialog
        open={listing === "project"}
        onClose={() => setListing(null)}
        onOpened={onOpened}
      />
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

/** Lines listed under each card: always this many, so the box is one size for everyone. */
const LINES = 2;
