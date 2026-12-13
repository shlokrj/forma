import { useEffect, useRef, useState } from "react";
import { useTheme } from "../look";
import { renderMermaid } from "../mermaid";
import { mermaidErrorSummary } from "../mermaidSource";

type State =
  { status: "drawing" } | { status: "ready"; svg: string } | { status: "error"; message: string };

export function MermaidBlock({ code }: { code: string }) {
  const [state, setState] = useState<State>({ status: "drawing" });
  const [showSource, setShowSource] = useState(false);
  const theme = useTheme();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let live = true;
    setState({ status: "drawing" });
    renderMermaid(code, theme).then(
      (svg) => live && setState({ status: "ready", svg }),
      (err: unknown) =>
        live &&
        setState({
          status: "error",
          message: mermaidErrorSummary(err instanceof Error ? err.message : String(err)),
        }),
    );
    return () => {
      live = false;
    };
  }, [code, theme]);

  const source = (
    <pre className="mermaid-source">
      <code>{code}</code>
    </pre>
  );

  if (state.status === "error") {
    return (
      <figure className="mermaid-block is-error">
        <p className="mermaid-error">
          This Mermaid diagram has a syntax error, so it's shown as code. {state.message}
        </p>
        {source}
      </figure>
    );
  }

  return (
    <figure className="mermaid-block">
      {state.status === "drawing" ? (
        <p className="mermaid-drawing muted">Drawing diagram…</p>
      ) : (
        <div
          className="mermaid-svg"
          // Rendered by mermaid with securityLevel "strict" (sanitized, no scripts).
          dangerouslySetInnerHTML={{ __html: state.svg }}
        />
      )}
      <figcaption className="mermaid-actions">
        <button type="button" onClick={() => setShowSource((v) => !v)} aria-expanded={showSource}>
          {showSource ? "Hide source" : "Show source"}
        </button>
        {state.status === "ready" && (
          <button type="button" onClick={() => dialogRef.current?.showModal()}>
            Open full size
          </button>
        )}
      </figcaption>
      {showSource && source}
      {state.status === "ready" && (
        <dialog
          ref={dialogRef}
          className="mermaid-dialog"
          aria-label="Diagram, full size"
          onClick={(e) => {
            // Clicking the backdrop closes the dialog.
            if (e.target === e.currentTarget) e.currentTarget.close();
          }}
        >
          <div className="mermaid-dialog-body" dangerouslySetInnerHTML={{ __html: state.svg }} />
          <form method="dialog">
            <button type="submit" className="btn">
              Close
            </button>
          </form>
        </dialog>
      )}
    </figure>
  );
}
