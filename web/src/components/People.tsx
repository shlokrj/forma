import { useState, type ReactNode } from "react";
import type { Person } from "../api";
import { handle, isGroup, profile, useProjectHistory, whoChanged } from "../people";

/** A face: their GitHub picture when the username is known, else their initials. */
export function Face({ person, size = 24 }: { person: Person; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initials =
    person.name
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?";
  return (
    <span className="face" style={{ width: size, height: size }} aria-hidden="true">
      {person.login && !broken ? (
        <img
          src={`https://github.com/${person.login}.png?size=${size * 2}`}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.42) }}>{initials}</span>
      )}
    </span>
  );
}

/** A person's name, linked to their GitHub profile when known, with the username beside it. */
export function Name({ person }: { person: Person }) {
  const link = profile(person);
  const name = <span className="who-name">{person.name}</span>;
  return (
    <>
      {link ? (
        <a href={link} target="_blank" rel="noreferrer" className="who-link">
          {name}
        </a>
      ) : (
        name
      )}
      {person.login && person.login !== person.name && (
        <span className="who-login">@{person.login}</span>
      )}
    </>
  );
}

/**
 * Who changed these files, in a group project (decision 035): the few who did most of it, with
 * their share of the changes. Nothing at all in a project one person made.
 */
export function WhoWorked({
  files,
  from,
  title = "Who worked on it",
  className = "details-section",
  level = 3,
}: {
  level?: 2 | 3;
  files: string[];
  /** What the shares are counted from, said under them. */
  from?: ReactNode;
  title?: string;
  className?: string;
}) {
  const { history } = useProjectHistory();
  if (!isGroup(history) || !files.length) return null;
  const who = whoChanged(history, files);
  const shown = who.filter((s, i) => i === 0 || s.share >= 0.08).slice(0, 4);
  if (!shown.length) return null;
  const others = who.length - shown.length;
  return (
    <section className={`${className} who`}>
      {level === 2 ? <h2>{title}</h2> : <h3>{title}</h3>}
      <ul className="who-list">
        {shown.map((s) => (
          <li key={s.index} title={`${handle(s.person)}: ${s.changes} of the changes`}>
            <Face person={s.person} size={20} />
            <span className="who-names">
              <Name person={s.person} />
            </span>
            <span className="who-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(4, Math.round(s.share * 100))}%` }} />
            </span>
            <span className="who-share">{Math.round(s.share * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="who-from">
        {from}
        {others > 0 &&
          `${from ? " " : ""}${others === 1 ? "One other" : `${others} others`} changed it a little.`}
      </p>
    </section>
  );
}
