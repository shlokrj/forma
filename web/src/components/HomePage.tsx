import { useEffect, useRef, useState } from "react";
import { type ScanPayload } from "../api";
import { HOME_HASH, ideaHash, placeOf } from "../route";
import { refreshGithub } from "../github";
import { draftName, lastIdea, lastPlace } from "../ideaDraft";
import { useHosted } from "../useHosted";
import { Settings } from "./Settings";
import { cx } from "./DocMapView";
import { CloseScene } from "./CloseScene";
import { FormScene } from "./FormScene";
import { OpenForm, recentProjects, SAMPLE, shortName } from "./OpenProject";
import { IdeaForm } from "./StartIdea";
import { type Door, Doors, focusField, StartDialog } from "./StartDialog";
import { HomeAmro } from "./HomeAmro";
import { Lines } from "./Lines";
import { Showcase } from "./Showcase";
import { BackTo, shortRepo, SiteBar, SiteFoot } from "./SiteBar";
import { sourceName } from "./TopBar";
import { Presence } from "./Presence";
import { reduceMotion } from "../look";

/** Put the cursor in one side's field. */
const focusDoor = (door: Door) => focusField(door === "idea" ? "front-idea" : "front-project");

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
  const [words, setWords] = useState<string | null>(null);
  /** What GitHub's sign-in came to, said once over the box. */
  const [signedIn, setSignedIn] = useState<string | null>(null);
  const [listing, setListing] = useState<Door | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const current = useCurrent(scan);
  useEffect(() => {
    if (!signedIn) return;
    const t = setTimeout(() => setSignedIn(null), 9000);
    return () => clearTimeout(t);
  }, [signedIn]);
  // The way back is to the page this tab came from: the idea, or else the project.
  const [from] = useState(() => (lastPlace() === "idea" ? lastIdea() : null));
  const back = from ? (
    <BackTo label={draftName(from)} href={ideaHash(from.id)} title={`Back to ${draftName(from)}`} />
  ) : (
    current && <BackTo label={shortRepo(current)} href="#/overview" title={`Back to ${current}`} />
  );
  // "#/idea" names no idea: an old address for writing one, which is done here now.
  useEffect(() => {
    const settle = () => {
      if (location.hash === HOME_HASH || placeOf(location.hash)?.at !== "home") return;
      // Back from signing in to GitHub: the project side, saying how it went.
      const github = new URLSearchParams(location.hash.split("?")[1] ?? "").get("github");
      history.replaceState(null, "", HOME_HASH);
      if (github) {
        void refreshGithub();
        setDoor("project");
        setSignedIn(
          github === "connected"
            ? "Signed in to GitHub. Paste a link to a private repo you let Forma read."
            : "GitHub didn't finish signing you in. Try again from “Private repo”.",
        );
        focusDoor("project");
        return;
      }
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
        {back}
        <Settings of="idea" />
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
            <Presence>
              {signedIn && (
                <p className="front-note" role="status">
                  {signedIn}
                </p>
              )}
            </Presence>
            <Doors door={door} onDoor={setDoor} />
            {/* Both are always laid out, so the box is one size whichever is open. */}
            <div className="front-panels">
              <div className={cx("front-panel", door === "idea" && "is-open")}>
                <IdeaForm
                  id="front-idea"
                  rows={LINES}
                  onLink={toProject}
                  fill={words}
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
      <HomeAmro
        onPut={(to, value) => {
          if (to === "idea") setWords(value);
          else setLink(value);
          begin(to);
        }}
      />
      <StartDialog
        open={listing !== null}
        door={listing ?? door}
        onClose={() => setListing(null)}
        onOpened={onOpened}
        {...(current && { project: current })}
      />
    </div>
  );
}

/**
 * The open project's name, when it is yours to go back to. A hosted Forma has one project open for
 * everyone, so there it is only offered to someone who opened it in this browser.
 */
function useCurrent(scan: ScanPayload | null): string | null {
  const hosted = useHosted();
  if (!scan || hosted === null) return null;
  const { name } = sourceName(scan);
  const mine = recentProjects().some(
    (r) => shortName(r).split(" at ")[0]!.toLowerCase() === name.toLowerCase(),
  );
  return hosted && !mine ? null : name;
}

/** Lines listed under each card: always this many, so the box is one size for everyone. */
const LINES = 2;
