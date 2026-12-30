import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "./DocMapView";
import { Icon, type IconName } from "./Icon";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  /** Its icon, the same for the same thing on an idea and on a project. */
  icon?: IconName;
  /** What it is for, shown on hover. */
  about: string;
  /** Shown beside the name. One that can fall to 0 still shows it, so the tabs stay put. */
  count?: number;
  /** Set when the count is of things that are wrong: what it counts, in words. */
  alert?: string;
  /** The number key that opens it. */
  digit: number;
}

/** The tabs in a bar, a project's or an idea's. The current one's pill slides from tab to tab. */
export function Tabs<T extends string>({
  label,
  tabs,
  current,
  onPick,
}: {
  label: string;
  tabs: TabItem<T>[];
  current: T;
  onPick: (id: T) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  const widths = tabs.map((t) => `${t.id}${t.count ?? ""}`).join();
  useLayoutEffect(() => {
    const measure = () => {
      const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
      setPill(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [current, widths]);
  // On a phone the tabs scroll sideways: keep the current one in sight.
  useEffect(() => {
    const bar = nav.current;
    const el = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !el || bar.scrollWidth <= bar.clientWidth) return;
    const left = el.offsetLeft - 16;
    const right = el.offsetLeft + el.offsetWidth + 16 - bar.clientWidth;
    if (bar.scrollLeft > left) bar.scrollTo({ left, behavior: "smooth" });
    else if (bar.scrollLeft < right) bar.scrollTo({ left: right, behavior: "smooth" });
  }, [current]);
  return (
    <nav className="tabs" aria-label={label} ref={nav}>
      {pill && (
        <span
          className="tab-pill"
          aria-hidden="true"
          style={{ width: pill.w, transform: `translateX(${pill.x}px)` }}
        />
      )}
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className="tab"
          aria-current={t.id === current ? "page" : undefined}
          aria-keyshortcuts={String(t.digit)}
          title={`${t.about} (${t.digit})`}
          onClick={() => onPick(t.id)}
        >
          {t.icon && <Icon name={t.icon} />}
          {t.label}
          {t.count !== undefined && (
            <span className={cx("tab-count", t.alert && "is-alert")} aria-label={t.alert}>
              {t.count}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
