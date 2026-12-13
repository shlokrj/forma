import { useEffect, useRef, useState } from "react";

const WIDTH_KEY = "forma.panelWidth";
const MIN = 360;
const max = () => Math.min(960, Math.round(window.innerWidth * 0.7));
const clamp = (w: number) => Math.max(MIN, Math.min(max(), Math.round(w)));

function setWidth(w: number | null) {
  const root = document.documentElement.style;
  if (w === null) root.removeProperty("--panel-w");
  else root.setProperty("--panel-w", `${w}px`);
}

/** Restores the width the side panel was last dragged to. */
export function restorePanelWidth() {
  const saved = Number(localStorage.getItem(WIDTH_KEY));
  if (saved) setWidth(clamp(saved));
}

/**
 * The side panel's left edge: drag it, or focus it and use the arrow keys, to make the panel
 * wider or narrower; double-click puts it back. The width is kept for next time.
 */
export function PanelResizer() {
  const [dragging, setDragging] = useState(false);
  const save = (w: number | null) => {
    setWidth(w);
    if (w === null) localStorage.removeItem(WIDTH_KEY);
    else localStorage.setItem(WIDTH_KEY, String(w));
  };
  const current = () =>
    (document.querySelector<HTMLElement>(".panel")?.getBoundingClientRect().width ?? 460) | 0;

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const panel = document.querySelector<HTMLElement>(".panel");
      const right = panel ? window.innerWidth - panel.getBoundingClientRect().right : 0;
      setWidth(clamp(window.innerWidth - right - e.clientX));
    };
    const up = () => {
      setDragging(false);
      save(current());
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    document.body.classList.add("is-resizing");
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("is-resizing");
    };
  }, [dragging]);

  return (
    <div
      className="panel-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Panel width"
      aria-valuemin={MIN}
      aria-valuemax={max()}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDoubleClick={() => save(null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        save(clamp(current() + (e.key === "ArrowLeft" ? 40 : -40)));
      }}
    />
  );
}

/** A file path that copies itself when clicked, and says so. */
export function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="panel-path copy-path"
      title="Copy the path"
      onClick={() => {
        void navigator.clipboard?.writeText(path).then(() => {
          setCopied(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {path}
      {/* Always laid out, so the path beside it doesn't move when it shows. */}
      <span className={`copy-path-note${copied ? " is-on" : ""}`} aria-live="polite">
        <span className="sr-only">{copied ? "Copied" : ""}</span>
        <span aria-hidden="true">Copied</span>
      </span>
    </button>
  );
}
