import type { ReactNode, Ref } from "react";
import { cx } from "./DocMapView";

/**
 * Where something is begun: an idea to write or a project to open. Both are the same card, with
 * a field, a line about it and its button, and the same kind of list under it, so switching
 * between them moves nothing. While it works, the card shows that instead (`busy`).
 */
export function StartBox({
  id,
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
  lines = false,
  maxLength,
  field,
  hint,
  error,
  action,
  ready,
  extra,
  busy,
  children,
}: {
  id: string;
  /** What the field is, for screen readers. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  /** Whether it takes more than one line; Enter then needs Cmd or Ctrl to submit. */
  lines?: boolean;
  maxLength?: number;
  field?: Ref<HTMLTextAreaElement & HTMLInputElement>;
  hint?: ReactNode;
  /** What went wrong, in the hint's place. */
  error?: string | null;
  action: string;
  ready: boolean;
  /** Another button, before the main one. */
  extra?: ReactNode;
  busy?: ReactNode;
  /** The list under the card. */
  children?: ReactNode;
}) {
  const shared = {
    id,
    ref: field,
    value,
    placeholder,
    ...(maxLength && { maxLength }),
  };
  return (
    <div className="start">
      <form
        className={cx("start-card", !!busy && "is-busy")}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) onSubmit();
        }}
      >
        {busy || (
          <>
            <label htmlFor={id} className="start-field">
              <span className="sr-only">{label}</span>
              {lines ? (
                <textarea
                  {...shared}
                  onChange={(e) => onChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
                    e.preventDefault();
                    if (ready) onSubmit();
                  }}
                />
              ) : (
                <input
                  {...shared}
                  onChange={(e) => onChange(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </label>
            <div className="start-foot">
              {error ? (
                <p className="start-hint is-error" role="alert" title={error}>
                  <span>{error}</span>
                </p>
              ) : (
                <p className="start-hint">{hint}</p>
              )}
              {extra}
              <button type="submit" className="btn btn-ink" disabled={!ready}>
                {action}
              </button>
            </div>
          </>
        )}
      </form>
      {children && (
        <div className="start-under" inert={!!busy}>
          {children}
        </div>
      )}
    </div>
  );
}

export interface StartItem {
  key: string;
  name: string;
  /** What or where it is, at the end of the line. */
  note: string;
  /** Where it leads, or what it does. */
  go: string | (() => void);
}

/** What was begun before, to go back to. */
export function StartList({
  title,
  items,
  all,
}: {
  title: string;
  items: StartItem[];
  /** Where the rest are, when these are not all. */
  all?: { count: number; go: () => void };
}) {
  return (
    <section className="start-list">
      <h3>
        {title}
        {all && (
          <button type="button" className="link-btn" onClick={all.go}>
            See all {all.count}
          </button>
        )}
      </h3>
      <ul>
        {items.map(({ key, name, note, go }) => {
          const words = (
            <>
              <span className="start-item-name">{name}</span>
              <span className="start-item-note">{note}</span>
            </>
          );
          return (
            <li key={key}>
              {typeof go === "string" ? (
                <a className="start-item" href={go}>
                  {words}
                </a>
              ) : (
                <button type="button" className="start-item" onClick={go}>
                  {words}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Something to try, for someone who has nothing of their own here yet. */
export function StartTry({ items }: { items: { label: string; go: () => void }[] }) {
  return (
    <div className="start-try">
      <span>Try one</span>
      {items.map((x) => (
        <button key={x.label} type="button" className="idea-chip" onClick={x.go}>
          {x.label}
        </button>
      ))}
    </div>
  );
}
