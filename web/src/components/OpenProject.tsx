import { useLinger } from "./Presence";
import { useEffect, useRef, useState } from "react";
import { fetchInfo, openProject, pickFolder, type ScanPayload } from "../api";
import { IDEA_HASH } from "../route";
import { withTransition } from "../transition";
import { Credit } from "./Credit";
import { LogoMark } from "./Logo";

const RECENT_KEY = "forma.recent";
const MAX_RECENT = 6;

export function recentProjects(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function rememberProject(input: string) {
  const list = [input, ...recentProjects().filter((x) => x !== input)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Private windows may refuse storage; recent projects are a convenience.
  }
}

const isGithub = (s: string) => /^(https?:\/\/)?(www\.)?github\.com\/|^github:/.test(s);

/**
 * A short label for a path or repo: the folder's name, or "owner/repo", with "at commit 1a2b3c4"
 * or "at main" when the link names one.
 */
export function shortName(s: string): string {
  const gh = s.match(
    /github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/(commits?|tree|blob)\/([^/\s#?]+))?(?:[/#?].*)?$/,
  );
  if (gh) {
    const [, owner, repo, kind, ref] = gh;
    if (!ref) return `${owner}/${repo}`;
    const commit = kind!.startsWith("commit") || /^[0-9a-f]{7,40}$/i.test(ref);
    return `${owner}/${repo} at ${commit ? `commit ${ref.slice(0, 7)}` : ref}`;
  }
  return plainName(s);
}

const plainName = (s: string) =>
  s
    .replace(/[#?].*$/, "")
    .replace(/\/+$/, "")
    .split("/")
    .filter(Boolean)
    .slice(isGithub(s) ? -2 : -1)
    .join("/") || s;

interface FormProps {
  onOpened: (scan: ScanPayload, input: string) => void;
  autoFocus?: boolean;
}

interface OpenFormProps extends FormProps {
  /**
   * Set on the first screen, which keeps its own logo: the form then shows no mark of its own
   * while reading, tells the screen when reading starts and stops, and glides between the two.
   */
  onBusy?: (busy: boolean) => void;
}

/** A GitHub link or a folder path, the recent ones, and what happens while it is read. */
export function OpenForm({ onOpened, autoFocus, onBusy }: OpenFormProps) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const choose = useRef<HTMLButtonElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  // A hosted Forma runs on a server: it can't see folders on your computer, so it doesn't offer them.
  const [hosted, setHosted] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void fetchInfo().then((i) => live && setHosted(i.hosted));
    return () => {
      live = false;
    };
  }, []);
  const [allRecent] = useState(recentProjects);
  const recent = hosted ? allRecent.filter(isGithub) : allRecent;

  useEffect(() => {
    if (!autoFocus || hosted === null) return;
    (hosted ? linkInput.current : choose.current)?.focus();
  }, [autoFocus, hosted]);

  const browse = async () => {
    setPicking(true);
    setError(null);
    try {
      const { path } = await pickFolder();
      if (path) await submit(path);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPicking(false);
    }
  };

  const submit = async (raw: string) => {
    const target = raw.trim();
    if (!target || busy) return;
    const change = onBusy ? withTransition : (fn: () => void) => fn();
    change(() => {
      setBusy(target);
      setError(null);
      onBusy?.(true);
    });
    try {
      const scan = await openProject(target);
      rememberProject(target);
      onOpened(scan, target);
    } catch (err) {
      change(() => {
        setError((err as Error).message);
        setBusy(null);
        onBusy?.(false);
      });
    }
  };

  if (busy) {
    return (
      <div className="open-busy" role="status">
        {!onBusy && (
          <span className="open-busy-mark" aria-hidden="true">
            <LogoMark size={56} />
          </span>
        )}
        <p className="open-busy-title">
          {isGithub(busy) ? "Downloading and reading" : "Reading"} {shortName(busy)}
        </p>
        <p className="open-busy-note">
          Forma reads every Markdown file, draws what they describe and checks it against the code.
          {isGithub(busy) && " A big repo can take a minute."}
        </p>
        <Elapsed github={isGithub(busy)} />
      </div>
    );
  }

  return (
    <form
      className="open-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(value);
      }}
    >
      {hosted === false && (
        <button
          ref={choose}
          type="button"
          className="open-choose"
          onClick={() => void browse()}
          disabled={picking}
        >
          <svg width="22" height="22" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          </svg>
          <span className="open-choose-text">
            <span className="open-choose-title">
              {picking ? "Choose a folder in the window that opened" : "Choose a folder"}
            </span>
            <span className="open-choose-note">
              A project on this computer, with its docs and code
            </span>
          </span>
        </button>
      )}
      <p className="open-or">{hosted ? "Paste a GitHub link" : "or open a GitHub repo"}</p>
      <label htmlFor="open-input" className="sr-only">
        GitHub link or folder path
      </label>
      <div className="open-row">
        <input
          ref={linkInput}
          id="open-input"
          className="open-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="github.com/owner/repo"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="btn btn-ink open-submit" disabled={!value.trim()}>
          Open
        </button>
      </div>
      {error && (
        <p className="open-error" role="alert">
          {error}
        </p>
      )}
      <p className="open-hint">
        {hosted
          ? "A branch, a folder in it (github.com/owner/repo/tree/main/docs) or a single commit works too. Forma reads only the Markdown and the code beside it."
          : "A branch or folder in one works too (github.com/owner/repo/tree/main/docs), and so does a folder path. Forma reads only the Markdown and the code beside it."}
      </p>
      {recent.length > 0 && (
        <div className="open-recent">
          <h3>Recent</h3>
          <ul>
            {recent.map((r) => (
              <li key={r}>
                <button type="button" className="open-recent-item" onClick={() => void submit(r)}>
                  <span className="open-recent-kind">{isGithub(r) ? "GitHub" : "Folder"}</span>
                  <span className="open-recent-name">{shortName(r)}</span>
                  <span className="open-recent-path">{r}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

/** The way in for someone with no repo yet. */
function StartFromIdea() {
  return (
    <a className="open-idea" href={IDEA_HASH}>
      <span className="open-idea-dot" aria-hidden="true" />
      <span className="open-choose-text">
        <span className="open-choose-title">Start from an idea</span>
        <span className="open-choose-note">
          No docs yet? Describe it, and get a prompt that has your agent write them
        </span>
      </span>
    </a>
  );
}

/** The first screen when Forma was started without a project. */
export function Welcome({ onOpened }: FormProps) {
  // One logo throughout: while a project is read, the headline gives way and the mark glides
  // down to sit above what is being read, its plates lifting; once read, it flies to the bar.
  const [busy, setBusy] = useState(false);
  return (
    <main className={busy ? "welcome is-busy" : "welcome"}>
      <div className="welcome-col">
        <span className="welcome-mark" aria-hidden="true">
          <LogoMark size={64} />
        </span>
        {!busy && (
          <>
            <h1 className="welcome-title">From an idea to a project you understand</h1>
            <p className="welcome-lede">
              Start with an idea and get docs your coding agent can build from. Or point Forma at a
              repo to see its architecture, and where its docs and code disagree.
            </p>
          </>
        )}
        {!busy && <StartFromIdea />}
        <OpenForm onOpened={onOpened} autoFocus onBusy={setBusy} />
      </div>
      <footer className="welcome-foot">
        <Credit />
      </footer>
    </main>
  );
}

/** "Open another project", from the bar. */
export function OpenDialog({
  open,
  onClose,
  onOpened,
}: FormProps & { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const filled = useLinger(open);
  return (
    <dialog
      ref={ref}
      className="open-dialog"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="open-title"
    >
      {filled && (
        <div className="open-dialog-body">
          <header>
            <h2 id="open-title">Open a project</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>
          <OpenForm onOpened={onOpened} autoFocus />
        </div>
      )}
    </dialog>
  );
}

/** Seconds since opening began, from 3 s on, and why a long wait is not a stuck one. */
function Elapsed({ github }: { github: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, []);
  // The line is always there, empty at first, so nothing moves when the time comes up.
  return (
    <p className="open-busy-elapsed">
      {seconds >= 3 && (
        <span>
          {seconds} seconds so far.
          {github &&
            seconds >= 15 &&
            " Still downloading from GitHub: how long that takes depends on the connection."}
        </span>
      )}
    </p>
  );
}
