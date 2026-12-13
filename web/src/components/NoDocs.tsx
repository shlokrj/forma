import { useEffect, useState } from "react";
import { fetchEarlierDocs, openProject, type EarlierPayload, type ScanPayload } from "../api";
import { OpenDialog } from "./OpenProject";
import { Settings } from "./Settings";
import { SiteBar, SiteFoot } from "./SiteBar";
import { IdeaDialog } from "./StartIdea";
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
  const [dialog, setDialog] = useState<"idea" | "project" | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const { name } = sourceName(scan);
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
      <SiteBar crumb={name} crumbTitle="Open another project" onCrumb={() => setDialog("project")}>
        <Settings />
      </SiteBar>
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
          <button type="button" className="link-btn" onClick={() => setDialog("idea")}>
            Describe the idea
          </button>{" "}
          and get a prompt that has your agent write the docs.
        </p>
        <button type="button" className="btn" onClick={() => setDialog("project")}>
          Open another project
        </button>
      </main>
      <SiteFoot />
      <IdeaDialog
        open={dialog === "idea"}
        onClose={() => setDialog(null)}
        onLink={(to) => {
          setLink(to);
          setDialog("project");
        }}
      />
      <OpenDialog
        open={dialog === "project"}
        onClose={() => {
          setDialog(null);
          setLink(null);
        }}
        fill={link}
        current={name}
        onOpened={onOpened}
      />
    </div>
  );
}
