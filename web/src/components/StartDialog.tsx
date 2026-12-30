import { useEffect, useState } from "react";
import type { ScanPayload } from "../api";
import { cx } from "./DocMapView";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";
import { OpenForm } from "./OpenProject";
import { IdeaForm } from "./StartIdea";

export type Door = "idea" | "project";
export const DOORS: { id: Door; label: string; icon: IconName }[] = [
  { id: "idea", label: "I have an idea", icon: "idea" },
  { id: "project", label: "I have a project", icon: "folder" },
];

/** Put the cursor in one side's field, as soon as that side is in sight and can take it. */
export function focusField(id: string) {
  const until = Date.now() + 2500;
  const focus = () => {
    const el = document.getElementById(id);
    el?.focus({ preventScroll: true });
    if (document.activeElement !== el && Date.now() < until) setTimeout(focus, 80);
  };
  focus();
}

/** The two ways in, side by side: the switch the front page has, wherever it is. */
export function Doors({ door, onDoor }: { door: Door; onDoor: (to: Door) => void }) {
  return (
    <div className="front-doors" role="group" aria-label="Where to start">
      <span className={cx("front-doors-pill", door === "project" && "is-right")} />
      {DOORS.map((d) => (
        <button key={d.id} type="button" aria-pressed={door === d.id} onClick={() => onDoor(d.id)}>
          <Icon name={d.icon} />
          {d.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The box the front page starts with, as a dialog: an idea or a project, whichever you are
 * on first. Every crumb opens it, so starting something is the same everywhere.
 */
export function StartDialog({
  open,
  door: first,
  onClose,
  onOpened,
  fill,
  idea,
  project,
}: {
  open: boolean;
  /** The side it opens on. */
  door: Door;
  onClose: () => void;
  onOpened: (scan: ScanPayload) => void;
  /** A link to put in the project field, ready to open. */
  fill?: string | null;
  /** The idea on the page now. */
  idea?: string;
  /** The project on the page now. */
  project?: string;
}) {
  const [door, setDoor] = useState<Door>(first);
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setDoor(first);
    setLink(fill ?? null);
    focusField(first === "idea" ? "start-idea" : "start-project");
  }, [open, first, fill]);
  const pick = (to: Door) => {
    setDoor(to);
    focusField(to === "idea" ? "start-idea" : "start-project");
  };
  return (
    <Dialog open={open} onClose={onClose} title="Ideas and projects" className="start-dialog">
      <Doors door={door} onDoor={pick} />
      {/* Both are always laid out, so the box is one size whichever is open. */}
      <div className="front-panels">
        <div className={cx("front-panel", door === "idea" && "is-open")}>
          <IdeaForm
            id="start-idea"
            onStarted={onClose}
            onLink={(to) => {
              // A link to a repo, written as an idea, is a project to open.
              setLink(to);
              pick("project");
            }}
            {...(idea !== undefined && { current: idea })}
          />
        </div>
        <div className={cx("front-panel", door === "project" && "is-open")}>
          <OpenForm
            id="start-project"
            fill={link}
            onOpened={onOpened}
            {...(project !== undefined && { current: project })}
          />
        </div>
      </div>
    </Dialog>
  );
}
