import { useEffect, useRef, useState } from "react";
import { fetchInfo, openProject, pickFolder, type ScanPayload } from "../api";
import { Busy } from "./Busy";
import { Dialog } from "./Dialog";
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
  /** A link to put in the field, ready to open. */
  fill?: string | null;
  /** A project to open at once, as if it had been typed in. */
  start?: string | null;
  /** List exactly this many lines, so the box they are in is always the same height. */
  rows?: number;
  /** Where all of them are, when there are more than that. */
  onAll?: () => void;
}

/** A GitHub link or a folder path, the recent ones, and what happens while it is read. */
export function OpenForm({ onOpened, autoFocus, start, fill, rows, onAll }: OpenFormProps) {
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
  const mine = hosted ? allRecent.filter(isGithub) : allRecent;
  const recent = mine.slice(0, rows ?? MAX_RECENT);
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
  useEffect(() => {
    if (fill) setValue(fill);
  }, [fill]);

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
        {...(onAll && mine.length > recent.length && { all: { count: mine.length, go: onAll } })}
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
  return (
    <Dialog open={open} onClose={onClose} title="Open a project">
      <OpenForm onOpened={onOpened} autoFocus />
    </Dialog>
  );
}
