import ReactMarkdown, { type Components } from "react-markdown";
import { cx } from "./DocMapView";

export interface AgentRun {
  status: "running" | "done" | "error";
  steps: string[];
  answer?: string;
  error?: string;
  model?: string;
  provider?: string;
}

const CITE_PART = /^([\w@./-]+\.[\w]+):(\d+)(?:[-–]\d+)?$/;

/**
 * "[docs/spec.md:14]" and "[a.md:3, b.ts:9]" in the model's answer become links the page opens at
 * that line. Anything else in brackets is left as written.
 */
export function linkCitations(text: string): string {
  return bracketed(text).replace(
    // "docs/spec.md:23 says…": file references written into a sentence link too.
    /(^|[\s(“"])((?:[\w@.-]+\/)*[\w@-][\w@.-]*\.[a-z]{1,5}):(\d+)\b/g,
    (_m, pre: string, file: string, line: string) =>
      `${pre}[${file}:${line}](cite:${encodeURIComponent(file)}:${line})`,
  );
}

function bracketed(text: string): string {
  return text.replace(/\[([^[\]\n]{3,300})\](?!\()/g, (whole, inner: string) => {
    const parts = inner.split(/\s*[;,]\s*/).map((p) => p.replace(/^`|`$/g, ""));
    if (!parts.every((p) => CITE_PART.test(p))) return whole;
    return parts
      .map((p) => {
        const [, file, line] = p.match(CITE_PART)!;
        return `[${file!.split("/").pop()}:${line}](cite:${encodeURIComponent(file!)}:${line})`;
      })
      .join(" ");
  });
}

/** The agent's work as it happens: each lookup, then the answer with its citations. */
export function AgentAnswer({
  run,
  onOpen,
}: {
  run: AgentRun;
  onOpen: (path: string, line: number) => void;
}) {
  const components: Components = {
    a({ href = "", children }) {
      const m = href.match(/^cite:(.+):(\d+)$/);
      if (m) {
        const file = decodeURIComponent(m[1]!);
        const line = Number(m[2]);
        return (
          <button
            type="button"
            className="source-link"
            onClick={() => onOpen(file, line)}
            title={`Open ${file} at line ${line}`}
          >
            {children}
          </button>
        );
      }
      return (
        <a href={href} target="_blank" rel="noreferrer noopener">
          {children}
        </a>
      );
    },
    h1: ({ children }) => <p className="agent-h">{children}</p>,
    h2: ({ children }) => <p className="agent-h">{children}</p>,
    h3: ({ children }) => <p className="agent-h">{children}</p>,
  };

  return (
    <article
      className={cx("agent", `is-${run.status}`)}
      aria-live="polite"
      aria-busy={run.status === "running"}
    >
      <ol className="agent-steps" aria-label="What it looked up">
        {run.steps.map((s, i) => (
          <li
            key={`${i}-${s}`}
            className={cx(run.status === "running" && i === run.steps.length - 1 && "is-now")}
          >
            {s}
          </li>
        ))}
        {run.status === "running" && (
          <li className="is-now agent-thinking">
            {run.steps.length ? "Putting the answer together" : "Reading the question"}
          </li>
        )}
      </ol>
      {run.answer && (
        <div className="agent-text">
          <ReactMarkdown components={components} urlTransform={(u) => u}>
            {linkCitations(run.answer)}
          </ReactMarkdown>
        </div>
      )}
      {run.error && (
        <p className="agent-error" role="alert">
          {run.error}
        </p>
      )}
      {run.status === "done" && run.provider !== "Forma" && (
        <p className="agent-by">
          Written by {run.model} from the lines it cites. Check them before relying on it.
        </p>
      )}
    </article>
  );
}
