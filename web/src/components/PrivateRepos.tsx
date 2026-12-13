import { useEffect, useId, useState } from "react";
import { GITHUB_SIGN_IN } from "../api";
import { connectToken, signOut, useGithub, useRepos } from "../github";
import { Dialog } from "./Dialog";
import { Swap } from "./Swap";
import { cx } from "./DocMapView";

const NEW_TOKEN = "https://github.com/settings/personal-access-tokens/new";

export const GithubMark = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" fill="currentColor">
    <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

export const LockMark = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <rect
      x="3.5"
      y="7"
      width="9"
      height="6.5"
      rx="1.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

/**
 * Private repos (decision 033): sign in to GitHub through Forma's app (read-only, for the repos
 * you pick), or with a token you make. Signed in, it says as whom, and signs out.
 */
export function PrivateRepos({ open, onClose }: { open: boolean; onClose: () => void }) {
  const github = useGithub();
  const repos = useRepos();
  const count = Array.isArray(repos) ? repos.length : null;
  const privates = Array.isArray(repos) ? repos.filter((r) => r.private).length : 0;
  const own = useId();
  // Without an app to sign in through, a token is the only way.
  const [withToken, setWithToken] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tokenOnly = github !== null && !github.app;
  const typing = withToken || tokenOnly;
  useEffect(() => {
    if (open) return;
    setToken("");
    setError(null);
    setWithToken(false);
  }, [open]);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await connectToken(token.trim());
      setToken("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Private repositories" className="private-dialog">
      {github?.connected ? (
        <div className="private-body">
          <p className="private-who">
            <GithubMark size={18} />
            <span>
              Signed in as <b>{github.login}</b>
              {github.via === "token" ? ", with a token" : ""}
            </span>
          </p>
          {/* Room for its longest wording, so the box keeps its size when the count comes. */}
          <p className="private-lede private-count">
            {count === null
              ? "Listing the repositories Forma can read for you."
              : count === 0
                ? github.via === "app"
                  ? "Forma can’t read any of your repositories yet. Choose the ones it may read."
                  : "Your token can’t read any repositories. Make one with access to Contents."
                : `Forma can read ${count} of your repositories${privates ? `, ${privates} of them private` : ""}. They’re listed under the link field, the ones you changed last first. Only you see what you open.`}
          </p>
          <div className="private-actions">
            <button type="button" className={cx("btn", count !== 0 && "btn-ink")} onClick={onClose}>
              Done
            </button>
            {github.manage && (
              <a
                className={cx("btn", count === 0 && "btn-ink")}
                href={github.manage}
                target="_blank"
                rel="noreferrer"
              >
                Choose repositories
              </a>
            )}
            <button
              type="button"
              className="btn private-out"
              onClick={() => void leave()}
              disabled={busy}
            >
              Sign out
            </button>
          </div>
          {/* What went wrong takes the note's place, so the box keeps its size. */}
          <p className={cx("private-note", error && "private-error")} aria-live="polite">
            {error ??
              "Private repos you open stay in Recent with a lock. Once you sign out, they ask you to sign in again, and nobody can open them from this browser without your GitHub."}
          </p>
        </div>
      ) : (
        <div className="private-body">
          <p className="private-lede">
            Connect GitHub to let Forma read your private repositories.
          </p>
          {typing ? (
            <form
              className="private-token"
              onSubmit={(e) => {
                e.preventDefault();
                void connect();
              }}
            >
              <label htmlFor={own}>Personal access token</label>
              <div className="private-token-row">
                <input
                  id={own}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="github_pat_…"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  maxLength={255}
                />
                <button type="submit" className="btn btn-ink" disabled={busy || !token.trim()}>
                  <Swap options={["Connect", "Checking"]} shown={busy ? 1 : 0} />
                </button>
              </div>
              <p className={cx("private-note", error && "private-error")} aria-live="polite">
                {error ?? (
                  <>
                    <a href={NEW_TOKEN} target="_blank" rel="noreferrer">
                      Make a fine-grained token
                    </a>{" "}
                    with read-only access to Contents, for just the repos you want.
                  </>
                )}
              </p>
            </form>
          ) : (
            <>
              <a className="btn btn-ink btn-lg private-go" href={GITHUB_SIGN_IN}>
                <GithubMark size={18} />
                Continue with GitHub
              </a>
              <p className={cx("private-note", error && "private-error")} aria-live="polite">
                {error ?? "Read-only, for just the repositories you pick."}
              </p>
            </>
          )}
          <details className="private-how">
            <summary>How your data is used</summary>
            <ul>
              <li>
                Forma copies the repo onto its server to read it, and deletes the copy when you open
                another project, sign out, or have been away for 45 minutes.
              </li>
              <li>
                Your sign-in is kept in the server's memory for this visit only. It is never saved,
                and never sent back to the page.
              </li>
              <li>Only you see the projects you open. Nobody else on this site can.</li>
              <li>
                If this Forma has a language model connected, the docs and your questions are sent
                to it, as with any repo.
              </li>
            </ul>
          </details>
          {!tokenOnly && (
            <div className="private-foot">
              <button type="button" className="link-btn" onClick={() => setWithToken((t) => !t)}>
                {typing ? "Continue with GitHub instead" : "Use a personal access token instead"}
              </button>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
