import { useEffect, useState } from "react";
import { fetchEarlierDocs, openProject, type EarlierPayload, type ScanPayload } from "../api";
import { IDEA_HASH } from "../route";
import { OpenForm } from "./OpenProject";
import { SiteBar, SiteFoot } from "./SiteBar";
import { sourceName } from "./TopBar";

type Earlier = EarlierPayload["earlier"];

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/**
 * A project with no Markdown. Some people delete their docs once a project is built; if the
 * repo's history still has them, offer to read the repo as it was before they went.
 */
export function NoDocs({
  scan,
  onOpened,
}: {
  scan: ScanPayload;
  onOpened: (scan: ScanPayload) => void;
}) {
  const github = scan.source.type === "github";
  const where = scan.source.type === "github" ? scan.source.url : scan.source.root;
  const [earlier, setEarlier] = useState<Earlier | "looking">(github ? "looking" : null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!github) return;
    let live = true;
    fetchEarlierDocs().then(
      (r) => live && setEarlier(r.earlier),
      () => live && setEarlier(null),
    );
    return () => {
      live = false;
    };
  }, [github, scan.scannedAt]);

  const openEarlier = async (link: string) => {
    setOpening(true);
    setError(null);
    try {
      onOpened(await openProject(link));
    } catch (err) {
      setError((err as Error).message);
      setOpening(false);
    }
  };

  return (
    <div className="site">
      <SiteBar crumb={sourceName(scan).name} />
      <main className="state no-docs">
        <h1>No Markdown files found</h1>
        <p>
          Forma looked in {where} for <code>.md</code>, <code>.mdx</code> and <code>.markdown</code>{" "}
          files, skipping anything listed in <code>.gitignore</code>.
        </p>
        {earlier === "looking" && (
          <p className="no-docs-looking" role="status">
            Looking through the repo's history for docs it used to have…
          </p>
        )}
        {earlier && earlier !== "looking" && (
          <section className="no-docs-earlier" aria-label="Docs in the history">
            <h2>
              The docs were removed in <code>{earlier.removedIn.slice(0, 7)}</code>
            </h2>
            {earlier.removedMessage && (
              <p className="no-docs-message">“{earlier.removedMessage}”</p>
            )}
            <p>
              Just before that, on {day(earlier.date)}, the repo had {earlier.docs}{" "}
              {earlier.docs === 1 ? "doc" : "docs"}. Forma can read it as it was then, with the code
              of that commit.
            </p>
            <button
              type="button"
              className="btn btn-ink btn-lg"
              disabled={opening}
              onClick={() => void openEarlier(earlier.link)}
            >
              {opening ? "Reading…" : `Read the docs from ${day(earlier.date)}`}
            </button>
            {error && (
              <p className="no-docs-error" role="alert">
                {error}
              </p>
            )}
          </section>
        )}
        <p>
          Still at the start?{" "}
          <a className="link-btn" href={IDEA_HASH}>
            Describe the idea
          </a>{" "}
          and get a prompt that has your agent write the docs.
        </p>
        <div className="no-docs-other">
          <h2>Open another project</h2>
          <OpenForm onOpened={(next) => onOpened(next)} />
        </div>
      </main>
      <SiteFoot />
    </div>
  );
}
