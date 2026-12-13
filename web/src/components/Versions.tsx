import { useEffect, useMemo, useRef, useState } from "react";
import { openProject, type ScanPayload } from "../api";
import { ago } from "../ago";
import { handle, useProjectHistory } from "../people";
import { Busy } from "./Busy";
import { Dialog } from "./Dialog";
import { Face } from "./People";
import { StartBox, StartList, type StartItem } from "./StartBox";
import { rememberProject } from "./OpenProject";

/** Where "the latest" was, for a repo opened at an old commit from here, by repo. */
const LATEST_KEY = "forma.latest";

type Github = Extract<ScanPayload["source"], { type: "github" }>;

/** A link that opens the repo (and the folder read) at a commit. */
export const linkAt = (s: Github, sha: string) =>
  s.subpath ? `${s.url}/tree/${sha}/${s.subpath}` : `${s.url}/commit/${sha}`;

/** A link to the repo as it is now: the branch and folder it was read from. */
export const latestLink = (s: Github) =>
  s.ref ? `${s.url}/tree/${s.ref}${s.subpath ? `/${s.subpath}` : ""}` : s.url;

function rememberLatest(s: Github) {
  try {
    const all = JSON.parse(sessionStorage.getItem(LATEST_KEY) ?? "{}") as Record<string, string>;
    all[s.url] = latestLink(s);
    sessionStorage.setItem(LATEST_KEY, JSON.stringify(all));
  } catch {
    // Without storage, the way back is the repo's default branch.
  }
}

function latestOf(s: Github): string {
  try {
    const all = JSON.parse(sessionStorage.getItem(LATEST_KEY) ?? "{}") as Record<string, string>;
    return all[s.url] ?? s.url;
  } catch {
    return s.url;
  }
}

/**
 * The repo's versions (decision 035): its recent commits, newest first, to read the repo as it
 * was at any of them, found by message, author or id. A commit not listed opens from its id.
 */
export function Versions({
  scan,
  open,
  onClose,
  onOpened,
}: {
  scan: ScanPayload;
  open: boolean;
  onClose: () => void;
  onOpened: (next: ScanPayload) => void;
}) {
  const { history } = useProjectHistory();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const s = scan.source.type === "github" ? scan.source : null;

  useEffect(() => {
    if (open) return;
    request.current?.abort();
    setTyped("");
    setError(null);
    setBusy(null);
  }, [open]);

  const q = typed.trim().toLowerCase();
  const id = /^[0-9a-f]{7,40}$/.test(q) ? q : null;
  const commits = useMemo(() => {
    const all = history?.commits ?? [];
    if (!q) return all;
    return all.filter((c) => {
      const p = history!.people[c.by];
      return (
        c.sha.startsWith(q) ||
        c.subject.toLowerCase().includes(q) ||
        p?.name.toLowerCase().includes(q) ||
        p?.login?.toLowerCase().includes(q)
      );
    });
  }, [history, q]);

  if (!s) return null;

  const go = async (link: string, label: string) => {
    if (request.current) return;
    const mine = new AbortController();
    request.current = mine;
    setBusy(label);
    setError(null);
    try {
      if (!s.pinned) rememberLatest(s);
      const next = await openProject(link, mine.signal);
      // In the lists too, as the commit it is, beside the repo itself.
      rememberProject(link);
      onOpened(next);
    } catch (err) {
      if (!mine.signal.aborted) setError((err as Error).message);
    } finally {
      request.current = null;
      setBusy(null);
    }
  };

  const here = s.commit;
  const listed = id ? commits.find((c) => c.sha.startsWith(id)) : undefined;
  // What Enter opens: the commit pasted, or the first one found.
  const first = id && !listed ? null : commits[0];
  const openFirst = () =>
    id && !listed
      ? void go(linkAt(s, id), `commit ${id.slice(0, 7)}`)
      : first && first.sha !== here
        ? void go(linkAt(s, first.sha), `commit ${first.sha.slice(0, 7)}`)
        : undefined;

  /** A mark the size of a face, so every row's name starts on one line. */
  const mark = (d: string) => (
    <span className="face version-mark" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="12" height="12">
        <path
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
  const items: StartItem[] = [
    ...(s.pinned && !q
      ? [
          {
            key: "latest",
            mark: mark("M8 13V3M4 7l4-4 4 4"),
            name: "Back to the latest",
            note: "What the branch has now",
            go: () => void go(latestOf(s), "the latest"),
          },
        ]
      : []),
    ...(id && !listed
      ? [
          {
            key: "typed",
            mark: mark("M8 2v3.5M8 10.5V14M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z"),
            name: `Commit ${id.slice(0, 7)}`,
            note: "Not listed here; Forma will look",
            go: () => void go(linkAt(s, id), `commit ${id.slice(0, 7)}`),
          },
        ]
      : []),
    ...(history
      ? commits.slice(0, 200).map((c): StartItem => {
          const p = history.people[c.by]!;
          const now = c.sha === here;
          return {
            key: c.sha,
            mark: <Face person={p} size={20} />,
            name: (
              <>
                <code className="version-sha">{c.sha.slice(0, 7)}</code>
                {c.subject || "No message"}
              </>
            ),
            note: now ? "Open now" : `${handle(p)}, ${ago(c.at)}`,
            here: now,
            // The one open already: nothing to read again.
            go: now ? onClose : () => void go(linkAt(s, c.sha), `commit ${c.sha.slice(0, 7)}`),
          };
        })
      : []),
  ];
  const empty =
    history === undefined
      ? "Listing the commits"
      : history === null
        ? "Forma couldn’t read this repo’s history. Paste a commit id to open one."
        : "No commit matches";

  return (
    <Dialog open={open} onClose={onClose} title="Versions" className="versions-dialog">
      <p className="versions-lede">
        Read {s.owner}/{s.repo} as it was at {s.pinned ? "another" : "an earlier"} commit.{" "}
        {s.pinned
          ? `You’re reading commit ${here?.slice(0, 7)}.`
          : `You’re reading the latest${s.ref ? ` on ${s.ref}` : ""}.`}
      </p>
      <StartBox
        id="versions-find"
        label="Find a commit"
        value={typed}
        onChange={setTyped}
        onSubmit={openFirst}
        placeholder="Find by message or author, or paste a commit id"
        hint={
          id && !listed
            ? `Enter opens commit ${id.slice(0, 7)}`
            : q && first
              ? `Enter opens ${first.sha.slice(0, 7)}`
              : history?.more
                ? `The last ${history.commits.length} commits. Paste an older one’s id.`
                : "Pick one, or find one by its message or author."
        }
        error={error}
        action="Open it"
        ready={!!(id || (q && first))}
        busy={
          busy && (
            <Busy
              title={`Reading ${s.owner}/${s.repo} at ${busy}`}
              note={
                busy === "the latest"
                  ? "The files as they are now, and the code beside them."
                  : "The files as they were then, and the code beside them."
              }
              onStop={() => request.current?.abort()}
            />
          )
        }
      >
        <StartList items={items} empty={empty} />
      </StartBox>
    </Dialog>
  );
}
