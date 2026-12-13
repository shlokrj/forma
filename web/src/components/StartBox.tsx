import { useState, type ReactNode, type Ref } from "react";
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
  error?: ReactNode;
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
                <p
                  className="start-hint is-error"
                  role="alert"
                  {...(typeof error === "string" && { title: error })}
                >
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
  name: ReactNode;
  /** What or where it is, at the end of the line. */
  note: string;
  /** Where it leads, or what it does. */
  go: string | (() => void);
  /** It is what the page shows now. */
  here?: boolean;
  /** A small sign before the name, as a lock for a private repo. */
  mark?: ReactNode;
  /** Takes it off the list. With `sure`, only once that is pressed too. */
  drop?: { word: string; sure?: string; go: () => void };
}

/** What was begun before, to go back to. */
export function StartList({
  title,
  items,
  all,
  action,
  empty,
}: {
  /** Left out when the list's heading is outside it. */
  title?: ReactNode;
  items: StartItem[];
  /** What to say, in a line's room, when there is nothing to list. */
  empty?: ReactNode;
  /** Where the rest are, when these are not all. */
  all?: { count: number; go: () => void };
  /** Something to do with the list, beside its title: "New chat". */
  action?: { label: string; go: () => void; disabled?: boolean };
}) {
  /** The one asked to be dropped, until it is pressed again. */
  const [asked, setAsked] = useState<string | null>(null);
  return (
    <section className="start-list">
      {title !== undefined && (
        <h3>
          {title}
          {all && (
            <button type="button" className="link-btn" onClick={all.go}>
              See all {all.count}
            </button>
          )}
          {action && (
            <button
              type="button"
              className="link-btn"
              onClick={action.go}
              disabled={action.disabled}
            >
              {action.label}
            </button>
          )}
        </h3>
      )}
      {/* Dropping a line leaves its room, so nothing under the pointer moves away from it. */}
      <ul
        ref={(el) => {
          if (el && items.some((x) => x.drop) && !el.style.minHeight)
            el.style.minHeight = `${el.offsetHeight}px`;
        }}
      >
        {items.length === 0 && empty && <li className="start-empty">{empty}</li>}
        {items.map(({ key, name, note, go, here, drop, mark }) => {
          const words = (
            <>
              <span className="start-item-name">
                {mark}
                {name}
              </span>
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
                <button
                  type="button"
                  className="start-item"
                  aria-current={here ? "page" : undefined}
                  onClick={go}
                >
                  {words}
                </button>
              )}
              {drop && (
                <button
                  type="button"
                  className="link-btn"
                  aria-label={`${asked === key ? "Really " : ""}${drop.word} ${typeof name === "string" ? name : key}`}
                  onClick={() => (drop.sure && asked !== key ? setAsked(key) : drop.go())}
                  onBlur={() => setAsked(null)}
                >
                  {asked === key ? drop.sure : drop.word}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
