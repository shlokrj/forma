import { useEffect, useId, useRef, type ReactNode } from "react";
import { useLinger } from "./Presence";

/**
 * A dialog over the page: a title, a way to close it, and what it holds, which stays until it has
 * faded. Esc and a click beside it close it too.
 */
export function Dialog({
  open,
  onClose,
  title,
  className = "",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // Ready to type in what there is to type in; otherwise the browser picks the close button.
      d.querySelector<HTMLElement>("[data-focus], textarea, input:not([type])")?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  const filled = useLinger(open);
  return (
    <dialog
      ref={ref}
      className={`open-dialog ${className}`}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby={id}
    >
      {filled && (
        <div className="open-dialog-body">
          <header>
            <h2 id={id}>{title}</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}
