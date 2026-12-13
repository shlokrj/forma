import { useEffect, useId, useRef, useState } from "react";
import { openProject, pickFolder, type ScanPayload } from "../api";
import { storedChanged, useStored } from "../stored";
import { useHosted } from "../useHosted";
import { Busy } from "./Busy";
import { StartBox, StartList } from "./StartBox";
import { GithubMark, LockMark, PrivateRepos } from "./PrivateRepos";
import { cx } from "./DocMapView";
import { ago } from "../ago";
import { refreshRepos, useGithub, useRepos } from "../github";
import type { GithubRepo } from "../api";

const RECENT_KEY = "forma.recent";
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

/** Signed in: "Your repositories" or "Recent", one press apart. */
function ListSwitch({ now }: { now: Shows }) {
  return (
    <span className="start-switch" role="group" aria-label="Which list">
      <button type="button" aria-pressed={now === "repos"} onClick={() => show("repos")}>
        Your repositories
      </button>
      <button type="button" aria-pressed={now === "recent"} onClick={() => show("recent")}>
        Recent
      </button>
    </span>
  );
}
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

export { ago } from "../ago";

/** What is typed, as words to find a repo by: "acme/api" from "github.com/acme/api". */
export const repoQuery = (text: string) =>
  text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\/?/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();

/**
 * Signed in, the repos to offer: the ones opened lately first, as they were, then the rest of
 * the visitor's own by when they last changed, all narrowed to what is typed.
 */
export function reposToOffer(recent: string[], repos: GithubRepo[], typed: string) {
  const mine = new Map(repos.map((r) => [r.name.toLowerCase(), r]));
  const opened = recent.filter(isGithub).map((input) => ({
    input,
    name: shortName(input),
    repo: mine.get(shortName(input).split(" ")[0]!.toLowerCase()),
  }));
  const seen = new Set(opened.map((o) => o.repo?.name));
  const all = [
    ...opened,
    ...repos
      .filter((r) => !seen.has(r.name))
      .map((repo) => ({ input: repo.url, name: repo.name, repo })),
  ];
  const q = repoQuery(typed);
  return q ? all.filter((x) => x.name.toLowerCase().includes(q)) : all;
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
  const [privateOpen, setPrivate] = useState(false);
  const repos = useRepos();
  const signedIn = hosted && github?.connected;
  const chosen = useStored(shows);
  const listRepos = signedIn && chosen === "repos";
  const allRecent = useStored(recentProjects);
  const mine = hosted ? allRecent.filter(isGithub) : allRecent;
  // A few letters of a name, not a link: Enter opens the first of the visitor's repos it fits.
  const match =
    listRepos && Array.isArray(repos) && value.trim() && !isGithub(value.trim())
      ? reposToOffer(mine, repos, value)[0]
      : undefined;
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
        onSubmit={() => void submit(match?.input ?? value)}
        placeholder="github.com/owner/repo"
        field={field}
        hint={
          match
            ? `Enter opens ${match.name}`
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
        {listRepos ? (
          <RepoList
            repos={repos}
            recent={mine}
            typed={value}
            rows={rows}
            current={current}
            manage={github?.manage}
            onAll={onAll}
            onPick={(input) => void submit(input)}
          />
        ) : (
          <StartList
            title={
              signedIn ? (
                <ListSwitch now="recent" />
              ) : recent.length ? (
                "Your projects"
              ) : (
                "Or try one"
              )
            }
            empty="Nothing opened yet"
            {...(onAll &&
              mine.length > recent.length && { all: { count: mine.length, go: onAll } })}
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
        )}
      </StartBox>
      {hosted && <PrivateRepos open={privateOpen} onClose={() => setPrivate(false)} />}
    </>
  );
}

/** Signed in to GitHub: the repos Forma can read for this visitor, to open with one press. */
function RepoList({
  repos,
  recent,
  typed,
  rows,
  current,
  manage,
  onAll,
  onPick,
}: {
  repos: ReturnType<typeof useRepos>;
  recent: string[];
  typed: string;
  rows: number | undefined;
  current: string | undefined;
  manage: string | undefined;
  onAll: (() => void) | undefined;
  onPick: (input: string) => void;
}) {
  const offered = Array.isArray(repos) ? reposToOffer(recent, repos, typed) : [];
  const shown = rows ? offered.slice(0, rows) : offered;
  const typing = repoQuery(typed) !== "";
  const empty =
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
      isRepo(typed) ? (
        "None of yours. Open it to read the link."
      ) : (
        "None of yours match"
      )
    ) : (
      <>
        Forma can’t read any yet.{" "}
        {manage && (
          <a className="link-btn" href={manage} target="_blank" rel="noreferrer">
            Choose repositories
          </a>
        )}
      </>
    );
  return (
    <StartList
      title={<ListSwitch now="repos" />}
      {...(onAll && offered.length > shown.length && { all: { count: offered.length, go: onAll } })}
      empty={empty}
      items={shown.map(({ input, name, repo }) => ({
        key: input,
        name,
        mark: repo?.private ? <LockMark /> : undefined,
        note:
          name === current
            ? "Open now"
            : repo
              ? repo.pushedAt
                ? `Changed ${ago(repo.pushedAt)}`
                : repo.private
                  ? "Private"
                  : "Public"
              : "Opened before",
        here: name === current,
        go: () => onPick(input),
      }))}
    />
  );
}
