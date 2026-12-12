import { useEffect, useState, type ReactNode } from "react";
import { LogoMark } from "./Logo";

/** What is being worked on, in the place it was asked for. */
export function Busy({
  title,
  children,
  slow,
  onStop,
}: {
  title: string;
  children: ReactNode;
  /** Said once it has taken a while: why it is not stuck. */
  slow?: string;
  onStop?: () => void;
}) {
  return (
    <div className="open-busy" role="status">
      <span className="open-busy-mark" aria-hidden="true">
        <LogoMark size={56} />
      </span>
      <p className="open-busy-title">{title}</p>
      <div className="open-busy-note">{children}</div>
      {onStop ? (
        <div className="open-busy-foot">
          <button type="button" className="btn" onClick={onStop}>
            Stop
          </button>
          <Elapsed slow={slow} />
        </div>
      ) : (
        <Elapsed slow={slow} />
      )}
    </div>
  );
}

/** Seconds since it began, from 3 s on, and why a long wait is not a stuck one. */
function Elapsed({ slow }: { slow: string | undefined }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, []);
  // The line is always there, empty at first, so nothing moves when the time comes up.
  return (
    <p className="open-busy-elapsed">
      {seconds >= 3 && (
        <span>
          {seconds} seconds so far.
          {slow && seconds >= 15 && ` ${slow}`}
        </span>
      )}
    </p>
  );
}
