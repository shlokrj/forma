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
  crumbTitle,
  onCrumb,
  tabs,
  children,
}: {
  crumb?: string;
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
