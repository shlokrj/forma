import { useEffect, useRef, useState } from "react";
import { fetchFile, type ScanPayload } from "../api";
import { isAlert } from "../checks";
import { sourceLink } from "../links";
import { CopyPath, PanelResizer } from "./PanelChrome";

interface Props {
  scan: ScanPayload;
  path: string;
  line?: number | null;
  onClose: () => void;
  onOpenDoc: (path: string, line: number) => void;
}

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A source file that verification points at, open at the line it found. */
export function CodePanel({ scan, path, line = null, onClose, onOpenDoc }: Props) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; lines: string[] }
    | { status: "error"; message: string }
  >({ status: "loading" });
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    fetchFile(path).then(
      (data) => live && setState({ status: "ready", lines: data.content.split(/\r?\n/) }),
      (err: Error) => live && setState({ status: "error", message: err.message }),
    );
    return () => {
      live = false;
    };
  }, [path, scan]);

  useEffect(() => {
    if (state.status !== "ready" || !line) return;
    const el = bodyRef.current?.querySelector(`[data-n="${line}"]`);
    requestAnimationFrame(() =>
      el?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" }),
    );
  }, [state, line]);

  // Doc lines that the checks tied to this file.
  const pointers = scan.verification.findings.filter((f) =>
    f.evidence.some((e) => e.anchor.path === path),
  );
  const open = sourceLink(scan.source, scan.root, path, line ?? undefined);
  const name = path.split("/").pop() ?? path;

  return (
    <section className="panel code-panel" aria-label={`Code: ${name}`}>
      <PanelResizer />
      <header key={path} className="panel-head">
        <div className="panel-tabrow">
          <span className="panel-tab">Code</span>
          <button type="button" className="panel-close" onClick={onClose} aria-label="Close file">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" fill="none" />
            </svg>
          </button>
        </div>
        <h2 className="panel-title">{name}</h2>
        <CopyPath path={path} />
        <div className="panel-actions">
          <a
            className="btn"
            href={open.href}
            target={scan.source.type === "github" ? "_blank" : undefined}
            rel="noreferrer"
          >
            {open.label}
          </a>
        </div>
        {pointers.length > 0 && (
          <div className="code-pointers">
            <p>
              {pointers.length === 1 ? "A doc line points here:" : "Doc lines that point here:"}
            </p>
            <ul>
              {pointers.slice(0, 6).map((f) => (
                <li key={f.id} className={isAlert(f) ? "is-alert" : undefined}>
                  <button
                    type="button"
                    className="inline-link"
                    onClick={() => onOpenDoc(f.claim.anchor.path, f.claim.anchor.startLine)}
                  >
                    {f.claim.anchor.path}:{f.claim.anchor.startLine}
                  </button>{" "}
                  {f.claim.text}
                </li>
              ))}
            </ul>
          </div>
        )}
      </header>
      <div className="panel-body code-body" ref={bodyRef}>
        {state.status === "loading" && (
          <p className="panel-notice panel-loading">Loading {name}…</p>
        )}
        {state.status === "error" && (
          <p className="panel-notice">Couldn't load this file. {state.message}</p>
        )}
        {state.status === "ready" && (
          <pre key={path} className="code-lines panel-arrive">
            {state.lines.map((text, i) => (
              <span
                key={i}
                className={i + 1 === line ? "code-line is-flash" : "code-line"}
                data-n={i + 1}
              >
                <span className="code-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="code-t">{text || " "}</span>
                {"\n"}
              </span>
            ))}
          </pre>
        )}
      </div>
    </section>
  );
}
