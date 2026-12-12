import { useLinger } from "./Presence";
import { useEffect, useRef } from "react";

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? "⌘" : "Ctrl";

/** Every key Forma answers to, grouped by what it is for. */
export const SHORTCUTS: { title: string; keys: { keys: string[][]; does: string }[] }[] = [
  {
    title: "Moving around",
    keys: [
      {
        keys: [["1"], ["7"]],
        does: "Overview, Docs, Features, Architecture, Timeline, Checks, Ask",
      },
      { keys: [["j"], ["k"]], does: "Next or previous item in a list of features or checks" },
      { keys: [["←"], ["→"]], does: "Back or on in a tour" },
      { keys: [["Esc"]], does: "Close what is open beside the page, or end a tour" },
    ],
  },
  {
    title: "Searching",
    keys: [
      { keys: [["/"], [MOD, "F"]], does: "Search this view" },
      { keys: [["Enter"], ["Shift", "Enter"]], does: "Next or previous match" },
      {
        keys: [
          [MOD, "G"],
          ["Shift", MOD, "G"],
        ],
        does: "Next or previous match, from anywhere",
      },
      { keys: [["Esc"]], does: "Clear the search, then leave the box" },
    ],
  },
  {
    title: "This list",
    keys: [{ keys: [["?"]], does: "Show these keys" }],
  },
];

/** The list of keyboard shortcuts, opened with "?". */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const filled = useLinger(open);
  return (
    <dialog
      ref={ref}
      className="open-dialog shortcuts-dialog"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="shortcuts-title"
    >
      {filled && (
        <div className="open-dialog-body">
          <header>
            <h2 id="shortcuts-title">Keyboard shortcuts</h2>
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
          {SHORTCUTS.map((g) => (
            <section key={g.title} className="shortcuts-group">
              <h3>{g.title}</h3>
              <dl>
                {g.keys.map((k) => (
                  <div key={k.does}>
                    <dt>
                      {k.keys.map((combo, i) => (
                        <span key={i} className="shortcut-combo">
                          {i > 0 && (
                            <span className="shortcut-or">
                              {k.keys[0]![0] === "1" ? "to" : "or"}
                            </span>
                          )}
                          {combo.map((key) => (
                            <kbd key={key}>{key}</kbd>
                          ))}
                        </span>
                      ))}
                    </dt>
                    <dd>{k.does}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </dialog>
  );
}

/** Whether a key press is someone typing, which shortcuts leave alone. */
export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target;
  return (
    t instanceof HTMLInputElement ||
    t instanceof HTMLTextAreaElement ||
    t instanceof HTMLSelectElement ||
    (t instanceof HTMLElement && t.isContentEditable)
  );
}

/**
 * j and k step through a list of ids, from the one selected; at the ends they stop. Left alone
 * while typing, with a modifier held, or while a dialog is open.
 */
export function useListKeys(
  ids: readonly string[],
  selected: string | undefined,
  select: (id: string) => void,
) {
  const latest = useRef({ ids, selected, select });
  latest.current = { ids, selected, select };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "j" && e.key !== "k") return;
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      const { ids: list, selected: at, select: go } = latest.current;
      if (!list.length) return;
      const i = at ? list.indexOf(at) : -1;
      const next = e.key === "j" ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
      if (next !== i) {
        e.preventDefault();
        go(list[next]!);
        // Keep the item in sight in its list.
        requestAnimationFrame(() =>
          document
            .querySelector(`[data-list-id="${CSS.escape(list[next]!)}"]`)
            ?.scrollIntoView({ block: "nearest" }),
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
