import { useEffect, useState } from "react";
import { decodeIdea } from "../../../src/idea/link";
import { loadDrafts, newDraft, saveDraft, signature } from "../ideaDraft";
import { HOME_HASH, ideaHash } from "../route";

/** The same code always makes the same idea, so opening a link twice keeps one copy. */
export function sharedId(code: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 0x01000193);
  return `s${(h >>> 0).toString(36)}`;
}

/**
 * An idea someone shared: read from the link itself, which never reaches the server, kept as one
 * of this browser's ideas, and opened. A link opened again goes to the copy already here, with any
 * changes made to it.
 */
export function OpenShared({ code }: { code: string }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const id = sharedId(code);
      if (!loadDrafts().some((d) => d.id === id)) {
        const h = await decodeIdea(code);
        if (!live) return;
        if ("error" in h) return setError(h.error);
        saveDraft({
          ...newDraft(h.text),
          id,
          form: h.form,
          answers: h.answers,
          choices: h.choices,
          edits: h.edits,
          shapedFrom: signature(h.text, h.answers),
        });
      }
      if (live) location.replace(ideaHash(id));
    })();
    return () => {
      live = false;
    };
  }, [code]);
  return (
    <main className="state">
      {error ? (
        <>
          <h1>This link has no idea in it</h1>
          <p>{error}</p>
          <a className="btn" href={HOME_HASH}>
            Write one of your own
          </a>
        </>
      ) : (
        <p className="muted state-slow">Opening the idea…</p>
      )}
    </main>
  );
}
