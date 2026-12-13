import type { ReactNode } from "react";
import { HOME_HASH } from "../route";
import { Credit } from "./Credit";
import { LogoMark } from "./Logo";

/** Forma's name, at the start of every bar: the way home from anywhere. */
export function Wordmark({ current = false }: { current?: boolean }) {
  return (
    <a
      className="wordmark"
      href={HOME_HASH}
      aria-label="forma, home"
      aria-current={current ? "page" : undefined}
      title={current ? undefined : "Home"}
    >
      <LogoMark />
      <span className="wordmark-text">forma</span>
    </a>
  );
}

/** Says a name in a bar opens a list. */
export function Chevron() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path
        d="M3 4.5l3 3 3-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The bar on pages that are not about an open project. `crumb` says where this one is. */
export function SiteBar({
  crumb,
  crumbDetail,
  crumbTitle,
  onCrumb,
  tabs,
  children,
}: {
  crumb?: string;
  /** A second line under the name, as a project's bar has its counts: "3 features, 6 parts". */
  crumbDetail?: string;
  /** What pressing it is for. */
  crumbTitle?: string;
  /** Opens the list this one is in, as a project's name does in its bar. */
  onCrumb?: () => void;
  tabs?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="site-bar glass">
      <Wordmark current={crumb === undefined} />
      {crumb !== undefined && (
        <>
          <span className="crumb-slash" aria-hidden="true">
            /
          </span>
          {onCrumb ? (
            <button
              type="button"
              className="topbar-source site-source"
              title={crumbTitle && `${crumb}. ${crumbTitle}`}
              onClick={onCrumb}
            >
              <span className="topbar-name">
                <span className="site-crumb">{crumb}</span>
                <Chevron />
              </span>
              {crumbDetail && <span className="topbar-stats">{crumbDetail}</span>}
            </button>
          ) : (
            <span className="site-crumb">{crumb}</span>
          )}
        </>
      )}
      {tabs}
      <span className="site-bar-end">{children}</span>
    </header>
  );
}

/** Who made it, in the middle at the foot of the page. */
export function SiteFoot() {
  return (
    <footer className="site-foot">
      <Credit />
    </footer>
  );
}

/** "owner/repo" says the repo; the owner is in the tooltip. */
export const shortRepo = (name: string) => name.split("/").pop() || name;

/**
 * The way back to where you were, in every bar: from an idea to the project open behind it, and
 * from a project to the idea you came from. An arrow and a short name, the whole one on hover.
 */
export function BackTo({ label, href, title }: { label: string; href: string; title: string }) {
  return (
    <a className="btn site-back" href={href} title={title}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path
          d="M10 3.5 5.5 8l4.5 4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{label}</span>
    </a>
  );
}

/** The bar's other way in: a project's bar starts an idea, an idea's bar opens a project. */
export function OtherWay({
  label,
  icon,
  onClick,
}: {
  label: string;
  /** Drawn alone where the bar is short of room. */
  icon: "idea" | "project";
  onClick: () => void;
}) {
  return (
    <button type="button" className="btn bar-other" onClick={onClick} title={label}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path
          d={icon === "idea" ? "M8 3.5v9M3.5 8h9" : "M2.5 4.5h4l1.5 1.5h5.5v6h-11z"}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{label}</span>
    </button>
  );
}
