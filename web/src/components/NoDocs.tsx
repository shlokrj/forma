import { useState } from "react";
import type { ScanPayload } from "../api";
import { StartDialog } from "./StartDialog";
import { Settings } from "./Settings";
import { SiteBar, SiteFoot } from "./SiteBar";
import { sourceName } from "./TopBar";
import { EmptyMark } from "./Icon";

/** A project with no Markdown: say where Forma looked, and offer the ways on. */
export function NoDocs({
  scan,
  onOpened,
}: {
  scan: ScanPayload;
  onOpened: (scan: ScanPayload) => void;
}) {
  const where = scan.source.type === "github" ? scan.source.url : scan.source.root;
  const [dialog, setDialog] = useState<"idea" | "project" | null>(null);
  const { name } = sourceName(scan);
  return (
    <div className="site">
      <SiteBar crumb={name} crumbTitle="Open another project" onCrumb={() => setDialog("project")}>
        <Settings />
      </SiteBar>
      <main className="state no-docs">
        <EmptyMark name="doc" />
        <h1>No Markdown files found</h1>
        <p>
          Forma looked in {where} for <code>.md</code>, <code>.mdx</code> and <code>.markdown</code>{" "}
          files, skipping anything listed in <code>.gitignore</code>.
        </p>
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
      <StartDialog
        open={dialog !== null}
        door={dialog ?? "project"}
        project={name}
        onClose={() => setDialog(null)}
        onOpened={onOpened}
      />
    </div>
  );
}
