import { useState } from "react";
import { draftName, draftNote, loadDrafts, removeDraft } from "../ideaDraft";
import { IDEA_HASH, ideaHash } from "../route";
import { Dialog } from "./Dialog";

/** Every idea kept in this browser: go to one, start another, or delete one. */
export function IdeasDialog({
  open,
  onClose,
  current,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  /** The one on the page now. */
  current?: string;
  onDeleted?: (id: string) => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Your ideas">
      <Ideas current={current} onClose={onClose} onDeleted={onDeleted} />
    </Dialog>
  );
}

function Ideas({
  current,
  onClose,
  onDeleted,
}: {
  current: string | undefined;
  onClose: () => void;
  onDeleted: ((id: string) => void) | undefined;
}) {
  const [ideas, setIdeas] = useState(loadDrafts);
  /** The one asked to be deleted, until it is pressed again. */
  const [sure, setSure] = useState<string | null>(null);
  const drop = (id: string) => {
    if (sure !== id) return setSure(id);
    removeDraft(id);
    setIdeas(loadDrafts());
    onDeleted?.(id);
  };
  return (
    <>
      {ideas.length > 0 ? (
        <ul className="ideas-list">
          {ideas.map((d) => (
            <li key={d.id}>
              <a
                className="start-item"
                href={ideaHash(d.id)}
                aria-current={d.id === current ? "page" : undefined}
                onClick={(e) => {
                  if (d.id === current) e.preventDefault();
                  onClose();
                }}
              >
                <span className="start-item-name">{draftName(d)}</span>
                <span className="start-item-note">
                  {d.id === current ? "Open now" : draftNote(d)}
                </span>
              </a>
              <button
                type="button"
                className="link-btn"
                aria-label={`${sure === d.id ? "Really delete" : "Delete"} ${draftName(d)}`}
                onClick={() => drop(d.id)}
                onBlur={() => setSure(null)}
              >
                {sure === d.id ? "Delete it" : "Delete"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">None yet. An idea is kept here as soon as you write it down.</p>
      )}
      <footer className="ideas-foot">
        <span className="muted">Kept in this browser only.</span>
        <a className="btn btn-ink" href={IDEA_HASH} onClick={onClose}>
          New idea
        </a>
      </footer>
    </>
  );
}
