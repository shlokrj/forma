import { useEffect, useId, useMemo, useRef, useState } from "react";
import { openProject, type ScanPayload } from "../api";
import { ago } from "../ago";
import { handle, useProjectHistory } from "../people";
import { Busy } from "./Busy";
import { Dialog } from "./Dialog";
import { Face } from "./People";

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
  const field = useId();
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
      onOpened(next);
    } catch (err) {
      if (!mine.signal.aborted) setError((err as Error).message);
    } finally {
      request.current = null;
      setBusy(null);
    }
  };

  const here = s.commit;
  return (
    <Dialog open={open} onClose={onClose} title="Versions" className="versions-dialog">
      <p className="versions-lede">
        Read {s.owner}/{s.repo} as it was at an earlier commit.{" "}
        {s.pinned
          ? `You’re reading commit ${here?.slice(0, 7)}.`
          : `You’re reading the latest${s.ref ? ` on ${s.ref}` : ""}.`}
      </p>
      <form
        className="versions-find"
        onSubmit={(e) => {
          e.preventDefault();
          const first = commits[0];
          if (id && !first) void go(linkAt(s, id), `commit ${id.slice(0, 7)}`);
          else if (first) void go(linkAt(s, first.sha), `commit ${first.sha.slice(0, 7)}`);
        }}
      >
        <label htmlFor={field} className="sr-only">
          Find a commit
        </label>
        <input
          id={field}
          type="search"
          data-focus
          autoComplete="off"
          spellCheck={false}
          placeholder="Find by message, author, or paste a commit id"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={!!busy}
        />
      </form>
      {busy ? (
        <div className="versions-busy">
          <Busy
            title={`Reading ${s.owner}/${s.repo} at ${busy}`}
            note={
              busy === "the latest"
                ? "The files as they are now, and the code beside them."
                : "The files as they were then, and the code beside them."
            }
            onStop={() => request.current?.abort()}
          />
        </div>
      ) : (
        <ul className="versions-list">
          {s.pinned && !q && (
            <li>
              <button
                type="button"
                className="version"
                onClick={() => void go(latestOf(s), "the latest")}
              >
                <span className="face version-mark" aria-hidden="true">
                  <svg viewBox="0 0 16 16" width="12" height="12">
                    <path
                      d="M8 13V3M4 7l4-4 4 4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="version-subject">Back to the latest</span>
                <span className="version-meta">Whatever the branch has now</span>
              </button>
            </li>
          )}
          {id && !commits.some((c) => c.sha.startsWith(id)) && (
            <li>
              <button
                type="button"
                className="version"
                onClick={() => void go(linkAt(s, id), `commit ${id.slice(0, 7)}`)}
              >
                <span className="version-subject">Open commit {id.slice(0, 7)}</span>
                <span className="version-meta">Not among the ones listed; Forma will look</span>
              </button>
            </li>
          )}
          {history === undefined && <li className="versions-note">Listing the commits</li>}
          {history === null && (
            <li className="versions-note">
              Forma couldn’t read this repo’s history. Paste a commit id above to open one.
            </li>
          )}
          {history && !commits.length && !id && (
            <li className="versions-note">No commit matches</li>
          )}
          {history &&
            commits.slice(0, 200).map((c) => {
              const p = history.people[c.by]!;
              const now = c.sha === here;
              return (
                <li key={c.sha}>
                  <button
                    type="button"
                    className="version"
                    aria-current={now || undefined}
                    disabled={now}
                    onClick={() => void go(linkAt(s, c.sha), `commit ${c.sha.slice(0, 7)}`)}
                  >
                    <Face person={p} size={20} />
                    <span className="version-subject" title={c.subject}>
                      {c.subject || "No message"}
                    </span>
                    <span className="version-meta">
                      {handle(p)}, {ago(c.at)}
                      {now ? ", open now" : ""}
                    </span>
                    <code className="version-sha">{c.sha.slice(0, 7)}</code>
                  </button>
                </li>
              );
            })}
          {history?.more && !q && (
            <li className="versions-note">
              Only the last {history.commits.length} commits are listed. Paste an older one’s id to
              open it.
            </li>
          )}
        </ul>
      )}
      {error && (
        <p className="versions-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
