import { useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { setupAgent, type AgentStatus } from "../api";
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
  modelConnected,
  onChange,
}: {
  run: AgentRun;
  onOpen: (path: string, line: number) => void;
  /** Whether a language model answered, or Forma's own reader. */
  modelConnected: boolean;
  onChange: () => void;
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
      {run.model &&
        run.status !== "running" &&
        (modelConnected ? (
          <p className="agent-by">
            Answered by {run.provider}, {run.model}. Check the cited lines before relying on it.{" "}
            <button type="button" className="link-btn" onClick={onChange}>
              Change model
            </button>
          </p>
        ) : (
          <p className="agent-by">
            Quoted from the docs by Forma's built-in reader, on this computer.{" "}
            <button type="button" className="link-btn" onClick={onChange}>
              Connect a free model
            </button>{" "}
            for answers in full sentences.
          </p>
        ))}
    </article>
  );
}

/**
 * Connect a free model so questions are answered in words. The key is checked against the
 * provider before it is kept, on this computer only.
 */
export function ConnectModel({
  status,
  lead,
  onConnected,
  onCancel,
}: {
  status: AgentStatus;
  lead: string;
  onConnected: (s: AgentStatus) => void;
  onCancel?: () => void;
}) {
  const [provider, setProvider] = useState(status.providers[0]?.id ?? "groq");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = status.providers.find((p) => p.id === provider);

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onConnected(await setupAgent({ provider, ...(key.trim() ? { apiKey: key.trim() } : {}) }));
      setKey("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="connect glass-card" aria-labelledby="connect-title">
      <h2 id="connect-title">{lead}</h2>
      <p className="connect-lede">
        A language model reads the docs and code for you, looks things up step by step and cites the
        lines it used. These all have a free tier.
      </p>
      {status.error && <p className="connect-error">{status.error}</p>}
      <form onSubmit={connect}>
        <div className="connect-providers" role="radiogroup" aria-label="Provider">
          {status.providers.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={p.id === provider}
              className={cx("connect-provider", p.id === provider && "is-on")}
              onClick={() => {
                setProvider(p.id);
                setError(null);
              }}
            >
              <span className="connect-provider-name">{p.label}</span>
              <span className="connect-provider-note">{p.note}</span>
            </button>
          ))}
        </div>
        {chosen?.needsKey ? (
          <>
            <div className="connect-row">
              <label htmlFor="connect-key" className="sr-only">
                {chosen.label} API key
              </label>
              <input
                id="connect-key"
                className="connect-input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={`Paste your ${chosen.label} key`}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <button type="submit" className="btn btn-ink" disabled={busy || !key.trim()}>
                {busy ? "Checking…" : "Connect"}
              </button>
            </div>
            <p className="connect-hint">
              <a href={chosen.keyUrl} target="_blank" rel="noreferrer noopener">
                Get a free {chosen.label} key
              </a>
              . It stays on this computer, in ~/.config/forma. Questions and the parts of the docs
              the model reads are sent to {chosen.label}.
            </p>
          </>
        ) : (
          <>
            <div className="connect-row">
              <button type="submit" className="btn btn-ink" disabled={busy}>
                {busy ? "Looking for Ollama…" : "Use Ollama"}
              </button>
            </div>
            <p className="connect-hint">
              Install it from{" "}
              <a href="https://ollama.com/download" target="_blank" rel="noreferrer noopener">
                ollama.com
              </a>{" "}
              and run <code>ollama pull qwen3</code>. Nothing leaves this computer.
            </p>
          </>
        )}
        {error && (
          <p className="connect-error" role="alert">
            {error}
          </p>
        )}
        {onCancel && (
          <button type="button" className="link-btn connect-cancel" onClick={onCancel}>
            Keep the current model
          </button>
        )}
      </form>
    </section>
  );
}
