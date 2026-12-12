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

/** The bar on pages that are not about an open project. `crumb` says where this one is. */
export function SiteBar({
  crumb,
  tabs,
  children,
}: {
  crumb?: string;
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
          <span className="site-crumb">{crumb}</span>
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
