import { useId, useState } from "react";
import type { DocCheck, DocsCheck, IdeaFile } from "../api";
import { KIND_SWATCH, swatchFill } from "../kinds";
import { cx } from "./DocMapView";

/** The docs worth writing, those Forma suggests first: tick the ones to have written. */
export function IdeaFiles({
  files,
  picked,
  onPick,
  check,
}: {
  files: IdeaFile[];
  picked: string[];
  onPick: (path: string, on: boolean) => void;
  /**
   * How the picked files read in the folder the agent writes in: null while it is first read,
   * undefined when the page isn't following a folder.
   */
  check?: DocsCheck | null;
}) {
  const following = check !== undefined;
  const states = new Map(check?.files.map((c) => [c.path, c]));
  const groups = [
    { title: "Suggested", files: files.filter((f) => f.picked) },
    { title: "If you need them", files: files.filter((f) => !f.picked) },
  ].filter((g) => g.files.length);
  return groups.map((g) => (
    <section key={g.title} className="ws-section">
      <h2>
        {g.title} <span className="muted">{g.files.length}</span>
      </h2>
      <ul className="req-list">
        {g.files.map((f) => (
          <FileRow
            key={f.path}
            file={f}
            picked={picked.includes(f.path)}
            onPick={(on) => onPick(f.path, on)}
            following={following}
            state={states.get(f.path)}
          />
        ))}
      </ul>
    </section>
  ));
}

function FileRow({
  file,
  picked,
  onPick,
  following,
  state,
}: {
  file: IdeaFile;
  picked: boolean;
  onPick: (on: boolean) => void;
  following: boolean;
  state: DocCheck | undefined;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className={cx("idea-file", picked && "is-picked")}>
      <div className="idea-file-row">
        <label>
          <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} />
          <span className="idea-file-path">
            <span
              className="idea-dot"
              style={{ background: swatchFill(KIND_SWATCH[file.kind]) }}
              aria-hidden="true"
            />
            {file.path}
          </span>
          <span className="idea-file-why">{file.why}</span>
          {state && state.state !== "missing" && state.state !== "written" && (
            <span className={cx("idea-file-note", state.state === "off" && "is-off")}>
              {state.note}
            </span>
          )}
        </label>
        {following && <FileState picked={picked} state={state} />}
        <button
          type="button"
          className="idea-file-more"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`What ${file.path} should cover`}
          title="What it should cover"
          onClick={() => setOpen(!open)}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <div className="idea-file-covers" id={id} inert={!open}>
        <ul>
          {file.covers.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    </li>
  );
}

const STATE_LABEL: Record<DocCheck["state"], string> = {
  written: "Written",
  elsewhere: "Written",
  off: "Not as asked",
  missing: "Not yet",
};

/** Where a picked file stands in the folder; its place is held while the folder is read. */
function FileState({ picked, state }: { picked: boolean; state: DocCheck | undefined }) {
  const s = picked ? state?.state : undefined;
  return (
    <span
      className={cx("idea-file-state", s && `is-${s}`)}
      title={picked ? state?.note : "Not asked for"}
    >
      {s ? STATE_LABEL[s] : ""}
    </span>
  );
}
