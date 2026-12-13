import ReactMarkdown, { type Components } from "react-markdown";
import { cx } from "./DocMapView";

export interface AgentRun {
  status: "running" | "done" | "error";
  steps: string[];
  answer?: string;
  error?: string;
  model?: string;
  provider?: string;
  /** Sentences left out because nothing Amro read backs them. */
  left?: number;
}

/** Hyphens and dashes, with the non-breaking one some models write. */
const DASH = "[-\\u2010-\\u2015]";
const RANGE = `(?:\\s*${DASH}\\s*L?\\d+)?`;
/** One citation: "docs/a.md:3", "a.md:3-L5", "a.md#L3", and OpenAI's "a.md†L3-L5" or "4†a.md:3". */
const CITE_PART = new RegExp(
  `^(?:\\d+†)?([^\\s:†#][^:†#]*\\.\\w+)(?:[:†#]\\s*|:?\\s+lines?\\s+)L?(\\d+)${RANGE}$`,
  "i",
);
/** A further line of the file just cited: the "12" in "a.md:3, 12". */
const CITE_MORE = new RegExp(`^L?(\\d+)${RANGE}$`, "i");
/** "docs/spec.md:23 says…": a reference written into a sentence. */
const IN_TEXT =
  '(^|[\\s(“"])((?:[\\w@.\\u2011-]+\\/)*[\\w@\\u2011-][\\w@.\\u2011-]*\\.[a-z]{1,5}):L?(\\d+)\\b' +
  `(?:${DASH}L?\\d+\\b)?`;
const REFS = new RegExp(`(\\S?)(?:\\[([^[\\]\\n]{3,300})\\](?!\\()|【([^【】\\n]{3,300})】)`, "g");

/** Marks a bracketed citation while the answer is put together. */
const MARK = "\uE000";
/** Citations before a full stop: the stop goes with its sentence, and the links follow it. */
const STOP_AFTER = new RegExp(
  `(?<=[\\p{L}\\p{N})*\`"”%])((?:\\s*${MARK}(?:\\[[^\\]]*\\]\\(cite:[^)]*\\) ?)+)+)([.,;:]+)(?=\\s|$)`,
  "gu",
);

/**
 * Citations in the model's answer become links the page opens at that line. The prompt asks for
 * "[docs/spec.md:14]", but models drift to their own habits (full-width brackets, "L" before a
 * line, daggers), so those are read too. Anything else in brackets is left as written.
 */
export function linkCitations(text: string): string {
  let out = "";
  let from = 0;
  for (const m of text.matchAll(REFS)) {
    const links = citeLinks(m[2] ?? m[3]!);
    if (!links) continue;
    const before = m[1]!;
    // A citation set tight against a word or another citation gets the space it needs.
    const after = before || (m.index === from && from > 0 ? "]" : "");
    const gap = after && !/[(“"]/.test(after) ? " " : "";
    out += linkInText(text.slice(from, m.index) + before) + gap + MARK + links;
    from = m.index + m[0].length;
  }
  return (out + linkInText(text.slice(from))).replace(STOP_AFTER, "$2$1").replaceAll(MARK, "");
}

const link = (label: string, file: string, line: string) =>
  `[${label}:${line}](cite:${encodeURIComponent(file)}:${line})`;

const plainPath = (file: string) => file.replace(/‑/g, "-").trim();

function linkInText(text: string): string {
  return text.replace(new RegExp(IN_TEXT, "g"), (_m, pre: string, file: string, line: string) => {
    const path = plainPath(file);
    return pre + link(path, path, line);
  });
}

/** The links for what a pair of brackets holds, or null when it isn't all citations. */
function citeLinks(inner: string): string | null {
  const links: string[] = [];
  let file = "";
  for (const raw of inner.split(/[;,]/)) {
    const part = raw.trim().replace(/^`|`$/g, "");
    const full = part.match(CITE_PART);
    const line = full ? full[2] : file && part.match(CITE_MORE)?.[1];
    if (!line) return null;
    if (full) file = plainPath(full[1]!);
    links.push(link(file.split("/").pop()!, file, line));
  }
  return links.join(" ");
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
          Written by <span title={run.model}>Amro</span> from the lines it cites.{" "}
          {run.left
            ? `It left out ${run.left === 1 ? "one thing" : `${run.left} things`} it couldn’t back up with what it read. `
            : ""}
          Check the lines before relying on it.
        </p>
      )}
    </article>
  );
}
