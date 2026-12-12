import { useLinger } from "./Presence";
import { useEffect, useRef, useState } from "react";
import { fetchInfo, openProject, pickFolder, type ScanPayload } from "../api";
import { Busy } from "./Busy";
import { StartBox, StartList } from "./StartBox";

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

export const isGithub = (s: string) => /^(https?:\/\/)?(www\.)?github\.com\/|^github:/.test(s);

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

/** Forma's own repo, for someone with few or none of their own to open yet. */
export const SAMPLE = "github.com/shlokrj/forma";

interface FormProps {
  onOpened: (scan: ScanPayload, input: string) => void;
  autoFocus?: boolean;
}

interface OpenFormProps extends FormProps {
  /** A project to open at once, as if it had been typed in. */
  start?: string | null;
  /** List exactly this many lines, so the box they are in is always the same height. */
  rows?: number;
}

/** A GitHub link or a folder path, the recent ones, and what happens while it is read. */
export function OpenForm({ onOpened, autoFocus, start, rows }: OpenFormProps) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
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
  const recent = (hosted ? allRecent.filter(isGithub) : allRecent).slice(0, rows ?? MAX_RECENT);
  const sample =
    recent.length < (rows ?? 1) && !recent.some((r) => shortName(r) === shortName(SAMPLE));

  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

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
    if (!target || request.current) return;
    const mine = new AbortController();
    request.current = mine;
    setBusy(target);
    setError(null);
    try {
      const scan = await openProject(target, mine.signal);
      rememberProject(target);
      onOpened(scan, target);
    } catch (err) {
      if (!mine.signal.aborted) setError((err as Error).message);
      setBusy(null);
    } finally {
      request.current = null;
    }
  };
  const latest = useRef(submit);
  latest.current = submit;
  useEffect(() => {
    if (start) void latest.current(start);
  }, [start]);

  return (
    <StartBox
      id="open-input"
      label={hosted ? "GitHub link" : "GitHub link or folder path"}
      value={value}
      onChange={setValue}
      onSubmit={() => void submit(value)}
      placeholder="github.com/owner/repo"
      field={field}
      hint={
        hosted
          ? "A branch, folder or commit link works too."
          : "A folder path or a commit works too."
      }
      error={error}
      action="Open it"
      ready={!!value.trim()}
      extra={
        hosted === false && (
          <button
            type="button"
            className="btn"
            onClick={() => void browse()}
            disabled={picking}
            title="Opens your computer's own folder window"
          >
            Choose a folder
          </button>
        )
      }
      busy={
        busy && (
          <Busy
            title={`Reading ${shortName(busy)}`}
            note={
              isGithub(busy)
                ? "The Markdown and the code beside it. A big repo can take a minute."
                : "The Markdown and the code beside it."
            }
            onStop={() => request.current?.abort()}
          />
        )
      }
    >
      <StartList
        title={recent.length ? "Your projects" : "Or try one"}
        items={[
          ...recent.map((r) => ({
            key: r,
            name: shortName(r),
            note: isGithub(r) ? "GitHub" : r,
            go: () => void submit(r),
          })),
          ...(sample
            ? [
                {
                  key: SAMPLE,
                  name: shortName(SAMPLE),
                  note: "An example",
                  go: () => void submit(SAMPLE),
                },
              ]
            : []),
        ]}
      />
    </StartBox>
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
