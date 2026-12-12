import { useEffect, useMemo, useRef, useState } from "react";
import { fetchDoc, type DocPayload, type ScanPayload, type Section } from "../api";
import { KIND_SWATCH, kindLabel, swatchFill, swatchVars } from "../kinds";
import { sourceLink } from "../links";
import { highlightSearch } from "../highlight";
import { findDoc } from "../paths";
import { Markdown } from "./Markdown";
import { CopyPath, PanelResizer } from "./PanelChrome";

interface Props {
  scan: ScanPayload;
  docId: string;
  /** Source line to scroll to and mark. */
  line?: number | null;
  onNavigate: (docId: string) => void;
  onClose: () => void;
  /** The model view that shows what this doc describes, if any. */
  modelView?: { label: string; onOpen: () => void } | null;
  /** What the search box holds: its words are marked in the doc. */
  query?: string;
}

const cache = new Map<string, Promise<DocPayload>>();
export const clearDocCache = () => cache.clear();

export function loadDoc(path: string) {
  let p = cache.get(path);
  if (!p) {
    p = fetchDoc(path);
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p;
}

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Outline({ sections, onJump }: { sections: Section[]; onJump: (id: string) => void }) {
  return (
    <ol className="outline">
      {sections.map((s) => (
        <li key={s.id}>
          <button type="button" onClick={() => onJump(s.id)}>
            {s.heading}
          </button>
          {s.children.length > 0 && s.depth < 3 && (
            <Outline sections={s.children} onJump={onJump} />
          )}
        </li>
      ))}
    </ol>
  );
}

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function DocPanel({
  scan,
  docId,
  line = null,
  onNavigate,
  onClose,
  modelView,
  query = "",
}: Props) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; data: DocPayload }
    | { status: "error"; message: string }
  >({ status: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const arriving = useRef(reduceMotion() ? 0 : 220);
  /** Section to scroll to once the next doc has rendered (from links like spec.md#auth). */
  const pendingAnchor = useRef<string | null>(null);

  const meta = scan.docs.find((d) => d.path === docId);
  const docIds = useMemo(() => new Set(scan.docs.map((d) => d.path)), [scan]);
  const nodeById = useMemo(() => new Map(scan.graph.nodes.map((n) => [n.id, n])), [scan]);

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    setNotice(null);
    bodyRef.current?.scrollTo({ top: 0 });
    // Drawing the first doc is the slow part: it waits until the panel has all but slid in.
    const arrived = arriving.current
      ? new Promise((done) => setTimeout(done, arriving.current))
      : null;
    arriving.current = 0;
    Promise.all([loadDoc(docId), arrived]).then(
      ([data]) => live && setState({ status: "ready", data }),
      (err: Error) => live && setState({ status: "error", message: err.message }),
    );
    return () => {
      live = false;
    };
  }, [docId, scan]);

  useEffect(() => {
    if (state.status !== "ready" || !pendingAnchor.current) return;
    const id = pendingAnchor.current;
    pendingAnchor.current = null;
    requestAnimationFrame(() => {
      bodyRef.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: "start" });
    });
  }, [state]);

  // Scroll to a source line ("spec.md:14") and mark the block it belongs to.
  useEffect(() => {
    const body = bodyRef.current;
    if (state.status !== "ready" || !body) return;
    body.querySelectorAll(".is-flash").forEach((el) => el.classList.remove("is-flash"));
    if (!line) return;
    let target: Element | null = null;
    for (const el of body.querySelectorAll<HTMLElement>(".prose [data-line]")) {
      if (Number(el.dataset.line) <= line) target = el;
      else break;
    }
    if (!target) return;
    target.classList.add("is-flash");
    requestAnimationFrame(() =>
      target!.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" }),
    );
  }, [state, line]);

  // The search's words are marked in the doc, as find in a browser marks them.
  useEffect(() => {
    if (state.status !== "ready") return;
    highlightSearch("forma-search", bodyRef.current?.querySelector(".prose") ?? null, query);
    return () => void highlightSearch("forma-search", null, "");
  }, [state, query]);

  const outgoing = scan.graph.edges.filter((e) => e.source === docId);
  const incoming = scan.graph.edges.filter((e) => e.target === docId);

  const jumpTo = (id: string) => {
    const el = bodyRef.current?.querySelector(`#${CSS.escape(id)}`);
    el?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
  };

  const followLink = (targetPath: string | null, fragment: string | null) => {
    const target = targetPath === null ? null : findDoc(targetPath, docIds);
    if (target) {
      if (target === docId) {
        if (fragment) jumpTo(fragment);
        return;
      }
      pendingAnchor.current = fragment;
      onNavigate(target);
      return;
    }
    setNotice(
      targetPath === null
        ? "That link points outside the scanned folder."
        : nodeById.get(`missing:${targetPath}`)
          ? `${targetPath} does not exist in the repo.`
          : `${targetPath} is not a Markdown doc, so it can't be shown here.`,
    );
  };

  if (!meta) {
    return (
      <section className="panel" aria-label="Document">
        <div className="panel-empty">
          <p>{docId} is not in this scan any more.</p>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    );
  }

  const { kind, confidence, reasons } = meta.classification;
  const open = sourceLink(scan.source, scan.root, meta.path, line ?? undefined);
  const { total, done } = {
    total: meta.tasks.length,
    done: meta.tasks.filter((t) => t.checked).length,
  };
  const fm = meta.frontmatter ? Object.entries(meta.frontmatter) : [];

  return (
    <section className="panel" aria-label={`Document: ${meta.title}`}>
      <PanelResizer />
      <header key={docId} className="panel-head" style={swatchVars(KIND_SWATCH[kind])}>
        <div className="panel-tabrow">
          <span className="panel-tab">{kindLabel(kind)}</span>
          <button
            type="button"
            className="panel-close"
            onClick={onClose}
            aria-label="Close document"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" fill="none" />
            </svg>
          </button>
        </div>
        <h2 className="panel-title">{meta.title}</h2>
        <CopyPath path={meta.path} />
        <div className="panel-actions">
          <a
            className="btn"
            href={open.href}
            target={scan.source.type === "github" ? "_blank" : undefined}
            rel="noreferrer"
          >
            {open.label}
          </a>
          {modelView && (
            <button type="button" className="btn" onClick={modelView.onOpen}>
              {modelView.label}
            </button>
          )}
        </div>
        <dl className="panel-facts">
          <div>
            <dt>Lines</dt>
            <dd>{meta.lineCount.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Words</dt>
            <dd>{meta.wordCount.toLocaleString()}</dd>
          </div>
          {total > 0 && (
            <div>
              <dt>Tasks done</dt>
              <dd>
                {done} of {total}
              </dd>
            </div>
          )}
        </dl>
      </header>

      <div className="panel-body" ref={bodyRef}>
        <details className="panel-why">
          <summary>Why it's classed as {kindLabel(kind)}</summary>
          <ul>
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="panel-why-note">
            Confidence {Math.round(confidence * 100)}%. Set <code>kind:</code> in the front matter
            to override.
          </p>
        </details>

        {(outgoing.length > 0 || incoming.length > 0) && (
          <div className="panel-links">
            <LinkList
              title="Links to"
              ids={outgoing.map((e) => ({ id: e.target, count: e.links.length }))}
              nodeById={nodeById}
              onNavigate={onNavigate}
            />
            <LinkList
              title="Linked from"
              ids={incoming.map((e) => ({ id: e.source, count: e.links.length }))}
              nodeById={nodeById}
              onNavigate={onNavigate}
            />
          </div>
        )}

        {meta.sections.length > 1 || (meta.sections[0]?.children.length ?? 0) > 0 ? (
          <nav className="panel-outline" aria-label="Contents">
            <h3>Contents</h3>
            <Outline sections={meta.sections} onJump={jumpTo} />
          </nav>
        ) : null}

        {fm.length > 0 && (
          <dl className="panel-frontmatter" aria-label="Front matter">
            {fm.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{formatValue(v)}</dd>
              </div>
            ))}
          </dl>
        )}

        {notice && (
          <p className="panel-notice" role="status">
            {notice}
          </p>
        )}

        <article className="prose">
          {state.status === "loading" && (
            <p className="muted panel-loading">Loading {meta.path}…</p>
          )}
          {state.status === "error" && (
            <p className="panel-notice">Couldn't load this doc. {state.message}</p>
          )}
          {state.status === "ready" && (
            <div key={docId} className="panel-arrive">
              <Markdown
                path={meta.path}
                content={state.data.content}
                onInternalLink={followLink}
                onAnchor={jumpTo}
              />
            </div>
          )}
        </article>
      </div>
    </section>
  );
}

function LinkList({
  title,
  ids,
  nodeById,
  onNavigate,
}: {
  title: string;
  ids: { id: string; count: number }[];
  nodeById: Map<string, ScanPayload["graph"]["nodes"][number]>;
  onNavigate: (id: string) => void;
}) {
  return (
    <div className="linklist">
      <h3>{title}</h3>
      {ids.length === 0 ? (
        <p className="muted">Nothing</p>
      ) : (
        <ul>
          {ids.map(({ id, count }) => {
            const n = nodeById.get(id);
            if (!n) return null;
            if (n.type === "doc") {
              return (
                <li key={id}>
                  <button type="button" onClick={() => onNavigate(id)} title={n.path}>
                    <span
                      className="linklist-swatch"
                      style={{ background: swatchFill(KIND_SWATCH[n.kind]) }}
                    />
                    <span className="linklist-title">{n.title}</span>
                    {count > 1 && <span className="linklist-count">{count}</span>}
                  </button>
                </li>
              );
            }
            return (
              <li key={id} className={n.type === "missing" ? "is-missing" : "is-file"}>
                <span className="linklist-file">
                  {n.type === "missing" ? "Missing: " : ""}
                  {n.type === "missing" ? (n.path ?? n.url) : n.path}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
