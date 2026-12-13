import { useEffect, useId, useRef, useState } from "react";
import { openProject, pickFolder, type ScanPayload } from "../api";
import { storedChanged, useStored } from "../stored";
import { useHosted } from "../useHosted";
import { Busy } from "./Busy";
import { StartBox, StartList } from "./StartBox";
import { GithubMark, LockMark, PrivateRepos } from "./PrivateRepos";
import { cx } from "./DocMapView";
import { useGithub } from "../github";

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
  keepProjects([input, ...recentProjects().filter((x) => x !== input)].slice(0, MAX_RECENT));
}

export function forgetProject(input: string) {
  keepProjects(recentProjects().filter((x) => x !== input));
  storedChanged();
}

export function clearProjects() {
  keepProjects([]);
  storedChanged();
}

function keepProjects(list: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Private windows may refuse storage; recent projects are a convenience.
  }
}

/** Only a link to a repo, with nothing said about it. */
export const isRepo = (text: string) => isGithub(text.trim()) && !/\s/.test(text.trim());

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
}

interface OpenFormProps extends FormProps {
  /** A link to put in the field, ready to open. */
  fill?: string | null;
  /** A project to open at once, as if it had been typed in. */
  start?: string | null;
  /** The field's, for what puts the cursor in it. */
  id?: string;
  /** The name of the project on the page now. */
  current?: string;
  /** List exactly this many lines, so the box they are in is always the same height. */
  rows?: number;
  /** Where all of them are, when there are more than that. */
  onAll?: () => void;
}

/** A GitHub link or a folder path, the recent ones, and what happens while it is read. */
export function OpenForm({ onOpened, start, fill, rows, onAll, id, current }: OpenFormProps) {
  const own = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  // A hosted Forma runs on a server: it can't see folders on your computer, so it doesn't offer them.
  const hosted = useHosted();
  const github = useGithub();
  const [privateOpen, setPrivate] = useState(false);
  const allRecent = useStored(recentProjects);
  const mine = hosted ? allRecent.filter(isGithub) : allRecent;
  const recent = mine.slice(0, rows ?? MAX_RECENT);
  const sample =
    recent.length < (rows ?? 1) && !recent.some((r) => shortName(r) === shortName(SAMPLE));

  // Closing the box stops what it was reading, as Stop does.
  useEffect(() => () => request.current?.abort(), []);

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
    <>
      <StartBox
        id={id ?? own}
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
        error={
          error &&
          (hosted && !github?.connected && /may be private/.test(error) ? (
            <>
              {error}{" "}
              <button type="button" className="link-btn" onClick={() => setPrivate(true)}>
                Connect GitHub
              </button>
            </>
          ) : (
            error
          ))
        }
        action="Open it"
        ready={!!value.trim()}
        extra={
          hosted === false ? (
            <button
              type="button"
              className="btn"
              onClick={() => void browse()}
              disabled={picking}
              title="Opens your computer's own folder window"
            >
              Choose a folder
            </button>
          ) : (
            hosted && (
              // A hosted Forma reads private repos with the visitor's own GitHub sign-in.
              <button
                type="button"
                className={cx("btn private-btn", github?.connected && "is-on")}
                onClick={() => setPrivate(true)}
                title={
                  github?.connected
                    ? `Signed in to GitHub as ${github.login}`
                    : "Open a private repo with your GitHub sign-in"
                }
              >
                {github?.connected ? <GithubMark /> : <LockMark />}
                {github?.connected ? github.login : "Private repo"}
              </button>
            )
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
              note: shortName(r) === current ? "Open now" : isGithub(r) ? "GitHub" : r,
              here: shortName(r) === current,
              go: () => void submit(r),
              ...(!rows && { drop: { word: "Remove", go: () => forgetProject(r) } }),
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
      {hosted && <PrivateRepos open={privateOpen} onClose={() => setPrivate(false)} />}
    </>
  );
}
