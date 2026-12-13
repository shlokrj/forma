import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { openProject, pickFolder, type ScanPayload } from "../api";
import { storedChanged, useStored } from "../stored";
import { useHosted } from "../useHosted";
import { Busy } from "./Busy";
import { StartBox, StartList } from "./StartBox";
import { GithubMark, LockMark, PrivateRepos } from "./PrivateRepos";
import { cx } from "./DocMapView";
import { ago } from "../ago";
import { refreshGithub, refreshRepos, useGithub, useGithubEnded, useRepos } from "../github";
import type { GithubRepo, SourceInfo } from "../api";
import type { StartItem } from "./StartBox";

const RECENT_KEY = "forma.recent";
/** When each recent project was last opened, by its name. */
const OPENED_KEY = "forma.openedAt";
/** Signed in, which list the project box shows: the visitor's repos, or what was opened lately. */
const SHOWS_KEY = "forma.projectList";
type Shows = "repos" | "recent";
const shows = (): Shows => {
  try {
    return localStorage.getItem(SHOWS_KEY) === "recent" ? "recent" : "repos";
  } catch {
    return "repos";
  }
};
function show(next: Shows) {
  try {
    localStorage.setItem(SHOWS_KEY, next);
  } catch {
    // Without storage the choice lasts until the page is left.
  }
  storedChanged();
}

/**
 * Signed in: "Your repositories" or "Recent", one press apart, with a line under the one shown
 * that slides to the other, as the pill under the front page's two doors does.
 */
function ListSwitch({ now }: { now: Shows }) {
  const box = useRef<HTMLSpanElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const on = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on) setBar({ x: on.offsetLeft, w: on.offsetWidth });
    };
    measure();
    void document.fonts?.ready.then(measure);
  }, [now]);
  return (
    <span ref={box} className="start-switch" role="group" aria-label="Which list">
      <button type="button" aria-pressed={now === "repos"} onClick={() => show("repos")}>
        Your repositories
      </button>
      <button type="button" aria-pressed={now === "recent"} onClick={() => show("recent")}>
        Recent
      </button>
      <span
        className="start-switch-bar"
        aria-hidden="true"
        style={bar ? { transform: `translateX(${bar.x}px) scaleX(${bar.w})` } : { opacity: 0 }}
      />
    </span>
  );
}
const MAX_RECENT = 6;

/** The projects opened here, newest first, each once. */
export function recentProjects(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    if (!Array.isArray(list)) return [];
    const kept: string[] = [];
    for (const x of list) {
      if (typeof x === "string" && !kept.some((k) => sameProject(k, x))) kept.push(x);
    }
    return kept;
  } catch {
    return [];
  }
}

export function rememberProject(input: string) {
  const kept = [input, ...recentProjects().filter((x) => !sameProject(x, input))].slice(
    0,
    MAX_RECENT,
  );
  keepProjects(kept);
  const when = openedTimes();
  when[openedKey(input)] = new Date().toISOString();
  keepOpened(when, kept);
}

const openedKey = (input: string) => shortName(input).toLowerCase();

function openedTimes(): Record<string, string> {
  try {
    const m = JSON.parse(localStorage.getItem(OPENED_KEY) ?? "{}") as unknown;
    return m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Keeps the times of the projects still listed, and no others. */
function keepOpened(when: Record<string, string>, listed: string[]) {
  const keys = new Set(listed.map(openedKey));
  try {
    localStorage.setItem(
      OPENED_KEY,
      JSON.stringify(Object.fromEntries(Object.entries(when).filter(([k]) => keys.has(k)))),
    );
  } catch {
    // As for the list itself.
  }
}

/** When a recent project was last opened here, if that was noted. */
export const openedAt = (input: string): string | undefined => openedTimes()[openedKey(input)];

/**
 * The same project twice: one repo, branch or folder however it was written. A repo opened at a
 * commit is kept once, at the last commit opened, beside the repo itself.
 */
export function sameProject(a: string, b: string): boolean {
  if (shortName(a).toLowerCase() === shortName(b).toLowerCase()) return true;
  const commit = (s: string) => /^commit /.test(versionOf(s) ?? "");
  return commit(a) && commit(b) && repoOf(a)?.toLowerCase() === repoOf(b)?.toLowerCase();
}

/** The repo a link names, as "owner/repo"; null for a folder. */
export function repoOf(s: string): string | null {
  const m = s.match(/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/#?]|$)/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** The version a link names: "commit 9da2d20", or a branch's name; null for the latest. */
export function versionOf(s: string): string | null {
  if (!repoOf(s)) return null;
  const name = shortName(s);
  const at = name.indexOf(" at ");
  return at > 0 ? name.slice(at + 4) : null;
}

/** What the page shows, named as `shortName` names a link to it, to mark it "Open now". */
export function projectKey(s: SourceInfo): string {
  if (s.type === "local") return plainName(s.root);
  const repo = `${s.owner}/${s.repo}`;
  if (s.pinned && s.commit) return `${repo} at commit ${s.commit.slice(0, 7)}`;
  return s.ref ? `${repo} at ${s.ref}` : repo;
}

/*
 * Repos known to be private, by "owner/repo", so a recent one can say it needs a sign-in once
 * the visitor has signed out, instead of failing when pressed. Only names are kept.
 */
const PRIVATE_KEY = "forma.privateRepos";
export function privateRepos(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(PRIVATE_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function markPrivate(repo: string) {
  const name = repo.toLowerCase();
  const known = privateRepos();
  if (known.includes(name)) return;
  try {
    localStorage.setItem(PRIVATE_KEY, JSON.stringify([name, ...known].slice(0, 100)));
  } catch {
    // Without storage, a private repo in the list just asks to sign in when pressed.
  }
  storedChanged();
}

export function forgetProject(input: string) {
  const kept = recentProjects().filter((x) => x !== input);
  keepProjects(kept);
  keepOpened(openedTimes(), kept);
  storedChanged();
}

export function clearProjects() {
  keepProjects([]);
  keepOpened({}, []);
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

export { ago } from "../ago";

/** What is typed, as words to find a repo by: "acme/api" from "github.com/acme/api". */
export const repoQuery = (text: string) =>
  text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\/?/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();

/** A line in a list of projects: what to open, its name, and the repo it is, when known. */
export interface Offered {
  input: string;
  name: string;
  repo?: GithubRepo | undefined;
}

/**
 * Signed in, "Your repositories": only what the sign-in can read, the one changed last first,
 * narrowed to what is typed. What was opened, yours or not and at whatever version, is "Recent".
 */
export function reposToOffer(repos: GithubRepo[], typed: string): Offered[] {
  const q = repoQuery(typed);
  return [...repos]
    .sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""))
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .map((repo) => ({ input: repo.url, name: repo.name, repo }));
}

/** "Recent", narrowed to what is typed, as the repos are. */
export function recentToOffer(recent: string[], typed: string): string[] {
  const q = repoQuery(typed);
  return q ? recent.filter((r) => shortName(r).toLowerCase().includes(q)) : recent;
}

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
  const ended = useGithubEnded();
  const [privateOpen, setPrivate] = useState(false);
  const repos = useRepos();
  const signedIn = !!hosted && !!github?.connected;
  const chosen = useStored(shows);
  const listRepos = signedIn && chosen === "repos";
  const allRecent = useStored(recentProjects);
  const privates = useStored(privateRepos);
  const mine = hosted ? allRecent.filter(isGithub) : allRecent;
  const offered = Array.isArray(repos) ? reposToOffer(repos, value) : [];
  // Signed in, typing narrows whichever list is shown.
  const found = signedIn ? recentToOffer(mine, value) : mine;
  const recent = found.slice(0, rows ?? MAX_RECENT);
  // A few letters of a name, not a link: Enter opens the first line of the list shown that fits.
  const named = value.trim() && !isGithub(value.trim());
  const match = !named
    ? undefined
    : listRepos
      ? offered[0]
      : signedIn && recent[0]
        ? { input: recent[0], name: shortName(recent[0]) }
        : undefined;
  const sample =
    !signedIn &&
    recent.length < (rows ?? 1) &&
    !recent.some((r) => shortName(r) === shortName(SAMPLE));

  /** One line, for a recent project or one of the visitor's repos. */
  const line = ({ input, name, repo }: Offered, list: "repos" | "recent"): StartItem => {
    const short = shortName(input);
    const version = versionOf(input);
    const here = !!current && short.toLowerCase() === current.toLowerCase();
    const known = repoOf(input)?.toLowerCase();
    const locked = repo?.private ?? (!!known && privates.includes(known));
    // Signed out, a private repo can't be read: pressing it offers the sign-in instead.
    const needsSignIn = locked && !!hosted && !github?.connected;
    const said = version
      ? version.startsWith("commit ")
        ? `Commit ${version.slice(7)}`
        : `Branch ${version}`
      : null;
    // Your repositories say when GitHub last saw a change; Recent says when you opened it.
    const opened = list === "recent" ? openedAt(input) : undefined;
    const about =
      list === "repos"
        ? repo?.pushedAt
          ? `Changed ${ago(repo.pushedAt)}`
          : "Yours"
        : opened
          ? said
            ? `${said}, opened ${ago(opened)}`
            : `Opened ${ago(opened)}`
          : (said ?? (isGithub(input) ? "Opened before" : input));
    return {
      key: input,
      name,
      ...(locked && { mark: <LockMark /> }),
      here,
      note: here
        ? version
          ? `Open now, ${version}`
          : "Open now"
        : needsSignIn
          ? "Sign in to open"
          : about,
      go: needsSignIn ? () => setPrivate(true) : () => void submit(input),
      ...(list === "recent" &&
        !rows && { drop: { word: "Remove", go: () => forgetProject(input) } }),
    };
  };
  const recentItems: StartItem[] = [
    ...recent.map((input) => {
      const name = repoOf(input) ?? shortName(input);
      const repo = Array.isArray(repos)
        ? repos.find((r) => r.name.toLowerCase() === name.toLowerCase())
        : undefined;
      return line({ input, name, repo }, "recent");
    }),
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
  ];
  const repoShown = rows ? offered.slice(0, rows) : offered;
  const repoItems = repoShown.map((o) => line(o, "repos"));
  const typing = repoQuery(value) !== "";
  const repoEmpty: ReactNode =
    repos === null ? (
      "Listing your repositories"
    ) : repos === "failed" ? (
      <>
        GitHub didn’t list your repositories.{" "}
        <button type="button" className="link-btn" onClick={() => void refreshRepos(true)}>
          Try again
        </button>
      </>
    ) : typing ? (
      isRepo(value) ? (
        "None of yours. Open it to read the link."
      ) : (
        "None of yours match"
      )
    ) : (
      <>
        Forma can’t read any yet.{" "}
        {github?.manage && (
          <a className="link-btn" href={github.manage} target="_blank" rel="noreferrer">
            Choose repositories
          </a>
        )}
      </>
    );
  const all =
    onAll &&
    (listRepos
      ? offered.length > repoShown.length && { count: offered.length, go: onAll }
      : found.length > recent.length && { count: found.length, go: onAll });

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
      // A repo that couldn't be read may mean the sign-in has gone: the button should say so.
      if (hosted) void refreshGithub();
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
        onSubmit={() => void submit(match?.input ?? value)}
        placeholder="github.com/owner/repo"
        field={field}
        hint={
          match
            ? `Enter opens ${match.name}`
            : ended
              ? `The GitHub sign-in for ${ended} ended. Sign in again with “Private repo”.`
              : hosted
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
                <span className="private-btn-words">
                  {github?.connected ? github.login : "Private repo"}
                </span>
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
        {signedIn ? (
          <>
            <div className="start-list-head">
              <ListSwitch now={chosen} />
              {all && (
                <button type="button" className="link-btn" onClick={all.go}>
                  See all {all.count}
                </button>
              )}
            </div>
            {/* Both lists are laid out, one over the other, and the one shown fades in. */}
            <div className="swap-panels">
              <div className={cx("swap-panel", listRepos && "is-open")} inert={!listRepos}>
                <StartList items={repoItems} empty={repoEmpty} />
              </div>
              <div className={cx("swap-panel", !listRepos && "is-open")} inert={listRepos}>
                <StartList
                  items={recentItems}
                  empty={typing ? "Nothing you opened matches" : "Nothing opened here yet"}
                />
              </div>
            </div>
          </>
        ) : (
          <StartList
            title={recent.length ? "Recent" : "Or try one"}
            {...(all && { all })}
            items={recentItems}
          />
        )}
      </StartBox>
      {hosted && <PrivateRepos open={privateOpen} onClose={() => setPrivate(false)} />}
    </>
  );
}
