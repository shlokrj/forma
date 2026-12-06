import type { WorkStatus } from "../api";
import { STATUS_LABELS } from "../kinds";

/** A small pie that fills with progress: empty, half, full. */
export function StatusBadge({ status }: { status: WorkStatus }) {
  if (status === "unknown") return null;
  return (
    <span className={`status status-${status}`}>
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        {status === "done" && <circle cx="6" cy="6" r="3.2" fill="currentColor" />}
        {status === "in-progress" && <path d="M6 2.8 A3.2 3.2 0 0 1 6 9.2 Z" fill="currentColor" />}
      </svg>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ProgressBar({
  done,
  total,
  label,
}: {
  done: number;
  total: number;
  label: string;
}) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <span className="progress" title={`${done} of ${total} ${label}`}>
      <span className="progress-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="progress-text">
        {done} of {total} {label}
      </span>
    </span>
  );
}
