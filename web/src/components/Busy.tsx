import { useEffect, useState } from "react";
import { LogoMark } from "./Logo";

/**
 * What is being worked on, in the card it was asked for in. One shape for an idea and a project:
 * what, one line about it, and Stop where the button that began it was.
 */
export function Busy({ title, note, onStop }: { title: string; note: string; onStop: () => void }) {
  return (
    <>
      <div className="busy" role="status">
        <span className="busy-mark" aria-hidden="true">
          <LogoMark size={44} />
        </span>
        <div className="busy-words">
          <p className="busy-title" title={title}>
            {title}
          </p>
          <p className="busy-note">{note}</p>
        </div>
      </div>
      <div className="start-foot">
        <Elapsed />
        <button type="button" className="btn" onClick={onStop}>
          Stop
        </button>
      </div>
    </>
  );
}

/** Seconds since it began, from 3 s on: a long wait is not a stuck one. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <p className="start-hint busy-elapsed">
      {seconds >= 3 && <span>{seconds} seconds so far</span>}
    </p>
  );
}
