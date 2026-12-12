import { useEffect, useRef, useState } from "react";
import { MAX_IDEA } from "../../../src/idea/types";
import { fetchInfo, type ScanPayload } from "../api";
import { draftName, loadDrafts, newDraft, saveDraft } from "../ideaDraft";
import { SWATCHES, swatchFill, type Swatch } from "../kinds";
import { ideaHash } from "../route";
import { cx } from "./DocMapView";
import { EXAMPLES } from "./IdeaPage";
import { OpenForm, recentProjects, shortName } from "./OpenProject";
import { SiteBar, SiteFoot } from "./SiteBar";
import { sourceName } from "./TopBar";

/** Forma's own repo, for someone with nothing of their own to open yet. */
const SAMPLE = "github.com/shlokrj/forma";

/** Pictures of the app itself, taken by `pnpm shots`. */
const SHOTS = import.meta.glob<string>("../shots/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});

interface Can {
  id: string;
  name: string;
  what: string;
  swatch: Swatch;
}

/** What Forma can do, in the order someone going from an idea to a project meets it. */
const CAN: { with: string; items: Can[] }[] = [
  {
    with: "With an idea",
    items: [
      {
        id: "idea",
        name: "See its form",
        what: "The parts your idea needs and what uses what, before there is any code.",
        swatch: "lemon",
      },
      {
        id: "prompt",
        name: "Get its docs written",
        what: "Settle what's open, tick the Markdown files you want, and hand your coding agent one prompt that writes them.",
        swatch: "apricot",
      },
    ],
  },
  {
    with: "With a project",
    items: [
      {
        id: "architecture",
        name: "Walk the architecture",
        what: "The parts of the system and what each one uses, with a tour that goes through them one at a time.",
        swatch: "sky",
      },
      {
        id: "features",
        name: "Follow a feature",
        what: "What the product does, each requirement, and the code that builds it.",
        swatch: "rose",
      },
      {
        id: "timeline",
        name: "See what's next",
        what: "What to fix and build next, the roadmap, and the log of what was done.",
        swatch: "mint",
      },
      {
        id: "checks",
        name: "Catch docs that drifted",
        what: "Where the docs and the code disagree: a value that differs, a file that is gone.",
        swatch: "coral",
      },
      {
        id: "ask",
        name: "Ask about it",
        what: "Questions in your own words, answered with the lines the answer comes from.",
        swatch: "lilac",
      },
      {
        id: "docs",
        name: "Map the docs",
        what: "Every Markdown file in the repo and which ones link to which.",
        swatch: "sea",
      },
    ],
  },
];

/** Forma's front door: what it does, and the two ways in. Always one click away, on the name. */
export function HomePage({
  scan,
  onOpened,
}: {
  scan: ScanPayload | null;
  onOpened: (scan: ScanPayload) => void;
}) {
  const [sample, setSample] = useState<string | null>(null);
  const project = useRef<HTMLElement>(null);
  const current = useCurrent(scan);
  return (
    <div className="site">
      <SiteBar>
        {current && (
          <a className="btn site-back" href="#/overview">
            <span>Back to {current}</span>
          </a>
        )}
      </SiteBar>
      <main className="front">
        <section className="front-top">
          <h1>From an idea to a project you understand</h1>
          <p>
            Forma turns an idea into docs your coding agent can build from, and a project's docs
            into something you can see, question and check.
          </p>
        </section>

        <div className="front-doors">
          <IdeaDoor />
          <section className="front-door" aria-labelledby="door-project" ref={project}>
            <h2 id="door-project">I have a project</h2>
            <p className="front-door-lede">Open a repo to see what its docs describe.</p>
            <OpenForm onOpened={onOpened} start={sample} recentMax={3} />
          </section>
        </div>

        <Showcase
          onSample={() => {
            setSample(SAMPLE);
            project.current?.scrollIntoView({ block: "center", behavior: "smooth" });
          }}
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

/** Write an idea here and it is given form on the next page. */
function IdeaDoor() {
  const [text, setText] = useState("");
  const [ideas] = useState(() => loadDrafts().slice(0, 3));
  const box = useRef<HTMLTextAreaElement>(null);
  const enough = text.trim().split(/\s+/).length >= 3;
  const start = () => {
    if (!enough) return;
    const draft = newDraft(text);
    saveDraft(draft);
    location.hash = ideaHash(draft.id, true);
  };
  return (
    <section className="front-door is-idea" aria-labelledby="door-idea">
      <h2 id="door-idea">I have an idea</h2>
      <p className="front-door-lede">Say what you want to make, however it comes out.</p>
      <form
        className="idea-box"
        onSubmit={(e) => {
          e.preventDefault();
          start();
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
              start();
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
    </section>
  );
}

/** What Forma does, each shown as it looks in the app. */
function Showcase({ onSample }: { onSample: () => void }) {
  const [active, setActive] = useState("idea");
  const all = CAN.flatMap((g) => g.items);
  const item = all.find((i) => i.id === active) ?? all[0]!;
  return (
    <section className="front-can" aria-labelledby="front-can-title">
      <h2 id="front-can-title">What you can do with it</h2>
      <div className="front-can-grid">
        <div className="front-can-list">
          {CAN.map((g) => (
            <div key={g.with} role="group" aria-label={g.with}>
              <h3>{g.with}</h3>
              {g.items.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  aria-pressed={i.id === active}
                  aria-controls="front-can-panel"
                  className="front-can-item"
                  onClick={() => setActive(i.id)}
                >
                  <span style={{ background: swatchFill(i.swatch) }} aria-hidden="true" />
                  {i.name}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div
          id="front-can-panel"
          role="region"
          aria-label={item.name}
          className="front-can-panel"
          style={
            {
              "--light": SWATCHES[item.swatch][0],
              "--deep": SWATCHES[item.swatch][1],
            } as React.CSSProperties
          }
        >
          <p key={item.id}>{item.what}</p>
          {/* All are there from the start, one shown: switching never waits for a picture. */}
          <div className="front-shots">
            {all.map((i) => (
              <picture key={i.id}>
                <source media="(max-width: 560px)" srcSet={SHOTS[`../shots/${i.id}-phone.webp`]} />
                <img
                  className={cx(i.id === active && "is-shown")}
                  src={SHOTS[`../shots/${i.id}.webp`]}
                  alt={i.id === active ? `Forma showing this: ${i.name.toLowerCase()}` : ""}
                  aria-hidden={i.id !== active}
                  loading="lazy"
                />
              </picture>
            ))}
          </div>
        </div>
        <p className="front-sample">
          <button type="button" className="link-btn" onClick={onSample}>
            Open Forma's own repo
          </button>{" "}
          to try it all on a real project.
        </p>
      </div>
    </section>
  );
}
