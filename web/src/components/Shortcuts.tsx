import { useEffect, useRef, useState } from "react";

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? "⌘" : "Ctrl";

interface Keys {
  title: string;
  keys: { keys: string[][]; does: string }[];
}

const TWICE = [["Double-click"]];
const LAST: Keys = {
  title: "Anywhere",
  keys: [
    { keys: [["Esc"]], does: "Close what is open" },
    { keys: [["?"]], does: "Show this list" },
  ],
};

/** Every key and gesture Forma answers to, grouped by what it is for. */
export const SHORTCUTS: Record<"project" | "idea", Keys[]> = {
  project: [
    {
      title: "Moving around",
      keys: [
        {
          keys: [["1"], ["7"]],
          does: "Overview, Docs, Features, Architecture, Timeline, Checks, Amro",
        },
        { keys: [["j"], ["k"]], does: "Next or previous item in a list of features or checks" },
        { keys: [["←"], ["→"]], does: "Back or on in a tour" },
        { keys: TWICE, does: "See a part of the architecture up close" },
        { keys: [["a"]], does: "Ask Amro about what is on screen" },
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
    LAST,
  ],
  idea: [
    {
      title: "Moving around",
      keys: [
        { keys: [["1"], ["4"]], does: "Overview, Questions, Files, Amro" },
        { keys: [["←"], ["→"]], does: "Previous or next question" },
        { keys: [["a"]], does: "Ask Amro about your idea" },
      ],
    },
    {
      title: "Changing it",
      keys: [
        { keys: TWICE, does: "Change a part, a feature, the name or the summary" },
        { keys: [["Delete"]], does: "Remove the part that is picked" },
        { keys: [[MOD, "Z"]], does: "Undo a change to the parts, features, name or files" },
        { keys: [["Shift", MOD, "Z"]], does: "Make it again" },
        { keys: [[MOD, "Enter"]], does: "Give the idea form, while writing it" },
      ],
    },
    LAST,
  ],
};

export type KeysOf = keyof typeof SHORTCUTS;

/** The shortcuts of one place, the one you are in first, and the other a press away. */
export function ShortcutList({ of }: { of: KeysOf }) {
  const [at, setAt] = useState(of);
  return (
    <>
      <div className="switch" role="group" aria-label="Shortcuts in">
        {(["idea", "project"] as const).map((x) => (
          <button key={x} type="button" aria-pressed={at === x} onClick={() => setAt(x)}>
            {x === "idea" ? "In an idea" : "In a project"}
          </button>
        ))}
      </div>
      {SHORTCUTS[at].map((g) => (
        <section key={g.title} className="shortcuts-group">
          <h3>{g.title}</h3>
          <dl>
            {g.keys.map((k) => (
              <div key={k.does}>
                <dt>
                  {k.keys.map((combo, i) => (
                    <span key={i} className="shortcut-combo">
                      {i > 0 && (
                        <span className="shortcut-or">{k.keys[0]![0] === "1" ? "to" : "or"}</span>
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
    </>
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
