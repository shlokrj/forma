import { useEffect, useRef, useState, type ReactNode } from "react";
import { Swap } from "./Swap";
import { useAgentStatus } from "../agentStatus";
import { addDrafts, clearDrafts, loadDrafts } from "../ideaDraft";
import {
  setLessMotion,
  setLook,
  readChoices,
  useLessMotion,
  useLook,
  LOOKS,
  type Look,
} from "../look";
import { HOME_HASH } from "../route";
import { storedChanged, useStored } from "../stored";
import { useHosted } from "../useHosted";
import { withTransition } from "../transition";
import { cx } from "./DocMapView";
import { Dialog } from "./Dialog";
import { clearProjects, recentProjects } from "./OpenProject";
import { isTyping, ShortcutList, type KeysOf } from "./Shortcuts";
import { PrivateRepos } from "./PrivateRepos";
import { signOut, useGithub } from "../github";

const PAGES = [
  { id: "general", label: "General" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "data", label: "Your data" },
] as const;
type Page = (typeof PAGES)[number]["id"];

/** The project on the page, for what can be done about it from here. */
export interface OpenNow {
  name: string;
  docs: number;
  onRescan: () => void;
  rescanning: boolean;
}

/**
 * Settings, at the end of every bar: how Forma looks, its shortcuts, and what it keeps in this
 * browser. "?" opens it at the shortcuts.
 */
export function Settings({ of = "project", project }: { of?: KeysOf; project?: OpenNow }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page>("general");
  const show = (to: Page) => {
    setPage(to);
    setOpen(true);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      show("shortcuts");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        className="btn icon-btn settings-btn"
        onClick={() => show("general")}
        aria-label="Settings"
        title="Settings"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M2 4.75h6.5M12.5 4.75H14M2 11.25h1.5M7.5 11.25H14"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="10.5" cy="4.75" r="2" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="5.5" cy="11.25" r="2" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Settings" className="settings">
        <div className="settings-body">
          <nav aria-label="Settings">
            {PAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-current={page === p.id ? "page" : undefined}
                onClick={() => setPage(p.id)}
              >
                {p.label}
              </button>
            ))}
          </nav>
          <div key={page} className="settings-page">
            {page === "general" && <General {...(project && { project })} />}
            {page === "shortcuts" && <ShortcutList of={of} />}
            {page === "data" && <Data onGone={() => setOpen(false)} />}
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** One thing to set: what it is, a line about it, and what sets it. */
function Row({
  title,
  about,
  children,
}: {
  title: string;
  about: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="settings-row">
      <div>
        <h3>{title}</h3>
        <p>{about}</p>
      </div>
      {children && <div className="settings-acts">{children}</div>}
    </section>
  );
}

const LOOK_LABELS: Record<Look, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
  festive: "Festive",
};

function General({ project }: { project?: OpenNow }) {
  const look = useLook();
  const less = useLessMotion();
  const status = useAgentStatus();
  return (
    <>
      <fieldset className="settings-looks">
        <legend>Theme</legend>
        <div>
          {LOOKS.map((l) => (
            <label key={l} className={cx("settings-look", look === l && "is-on")}>
              <input
                type="radio"
                name="look"
                className="sr-only"
                checked={look === l}
                onChange={() => withTransition(() => setLook(l))}
              />
              <span className={`settings-sample is-${l}`} aria-hidden="true">
                <i />
                <i />
              </span>
              {LOOK_LABELS[l]}
            </label>
          ))}
        </div>
      </fieldset>
      <Row title="Less motion" about="Things change without gliding or drifting.">
        <button
          type="button"
          role="switch"
          aria-checked={less}
          aria-label="Less motion"
          className="settings-switch"
          onClick={() => setLessMotion(!less)}
        />
      </Row>
      <Row
        title="Model"
        about={
          !status
            ? "Looking…"
            : status.ready
              ? `Amro shapes ideas and answers questions with ${status.provider}'s ${status.model}${
                  status.source === "local" ? ", on this computer." : "."
                }`
              : "None is connected, so Forma's own rules read ideas and docs."
        }
      />
      <GithubRow />
      {project && (
        <Row
          title={project.name}
          about={`${project.docs} ${project.docs === 1 ? "doc" : "docs"}, read again on their own when files change.`}
        >
          <button
            type="button"
            className="btn settings-wide"
            disabled={project.rescanning}
            onClick={project.onRescan}
          >
            {project.rescanning ? "Reading…" : "Read again"}
          </button>
        </Row>
      )}
    </>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function Data({ onGone }: { onGone: () => void }) {
  const ideas = useStored(loadDrafts);
  const projects = useStored(recentProjects);
  const status = useAgentStatus();
  const hosted = useHosted();
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);

  const save = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(ideas, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "forma-ideas.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  const bring = async (from: File) => {
    let n: number;
    try {
      n = addDrafts(JSON.parse(await from.text()));
    } catch {
      return setNote("That file isn't a copy of ideas from Forma.");
    }
    setNote(n ? `Added ${plural(n, "idea")}.` : "Nothing new in that file, or no room for more.");
  };
  const everything = () => {
    for (const store of [localStorage, sessionStorage])
      for (const key of Object.keys(store)) if (key.startsWith("forma.")) store.removeItem(key);
    readChoices();
    storedChanged();
    onGone();
    location.hash = HOME_HASH;
  };

  return (
    <>
      <Row
        title="Ideas"
        about={
          note ? (
            <span role="status">{note}</span>
          ) : ideas.length ? (
            `${plural(ideas.length, "idea")}, with your answers and changes.`
          ) : (
            "None yet."
          )
        }
      >
        <button type="button" className="btn" disabled={!ideas.length} onClick={save}>
          Save a copy
        </button>
        <button type="button" className="btn" onClick={() => file.current?.click()}>
          Add from a copy
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = "";
            if (picked) void bring(picked);
          }}
        />
        <Sure
          word="Delete all"
          disabled={!ideas.length}
          go={() => {
            setNote(null);
            clearDrafts();
          }}
        />
      </Row>
      <Row
        title="Projects"
        about={
          projects.length
            ? `${plural(projects.length, "link")} to what you opened. Not the projects themselves.`
            : "None opened yet."
        }
      >
        <Sure word="Clear the list" disabled={!projects.length} go={clearProjects} />
      </Row>
      <Row title="Everything" about="Ideas, projects and settings, as if you were never here.">
        <Sure word="Delete it all" go={everything} />
      </Row>
      <p className="settings-note">
        All of this is kept in this browser only.
        {status?.ready &&
          status.source !== "local" &&
          ` Amro sends ${status.provider} an idea when you give it form, and what you ask.`}
        {hosted &&
          " The project that is open here is open for everyone using this site, so keep to public ones."}
      </p>
    </>
  );
}

/** Deletes on the second press. It is as wide for both, so nothing beside it moves. */
function Sure({ word, go, disabled }: { word: string; go: () => void; disabled?: boolean }) {
  const [asked, setAsked] = useState(false);
  return (
    <button
      type="button"
      className={cx("btn settings-wide", asked && "is-danger")}
      disabled={disabled}
      onBlur={() => setAsked(false)}
      onClick={() => {
        if (asked) go();
        setAsked(!asked);
      }}
    >
      {asked ? "Are you sure?" : word}
    </button>
  );
}

/** Private repos (decision 033): who is signed in to GitHub here, to sign out; or how to sign in. */
function GithubRow() {
  const github = useGithub();
  const hosted = useHosted();
  const [signing, setSigning] = useState(false);
  // Laid out while the sign-in is still being asked about, so Settings keeps its size.
  if (!hosted && !github?.connected) return null;
  const connected = !!github?.connected;
  return (
    <>
      <Row
        title="GitHub"
        about={
          github === null
            ? "Checking whether you’re signed in to GitHub."
            : connected
              ? `Signed in as ${github.login}, for private repos. Only you see what you open.`
              : "Sign in to open private repos. Read-only, and only you see them."
        }
      >
        <button
          type="button"
          className="btn settings-wide"
          disabled={github === null}
          onClick={() => (connected ? void signOut() : setSigning(true))}
        >
          <Swap options={["Sign in", "Sign out"]} shown={connected ? 1 : 0} />
        </button>
      </Row>
      <PrivateRepos open={signing} onClose={() => setSigning(false)} />
    </>
  );
}
