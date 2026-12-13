import { callAmro } from "../amro";

/** "Amro" in a sentence, underlined, that opens Amro's panel: the name for whichever model answers. */
export function AmroName() {
  return (
    <button
      type="button"
      className="link-btn amro-name"
      onClick={(e) => {
        // A click inside a form or a list row is for Amro, not for them.
        e.preventDefault();
        e.stopPropagation();
        callAmro();
      }}
      title="Open Amro"
    >
      Amro
    </button>
  );
}
