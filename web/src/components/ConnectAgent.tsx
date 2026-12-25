import { useEffect, useLayoutEffect, useState } from "react";
import type { IdeaAnswer, IdeaForm } from "../../../src/idea/types";
import type { IdeaEdits } from "../../../src/idea/edits";
import {
  fetchConnect,
  pickFolder,
  startIdea,
  type ConnectPayload,
  type StartPayload,
} from "../api";
import { Dialog } from "./Dialog";
import { makeHandoff } from "../../../src/idea/handoff";
import { encodeIdea, ideaLink } from "../../../src/idea/link";

/** What goes to the folder: the idea as the page has it. */
export interface IdeaToStart {
  text: string;
  form: IdeaForm;
  answers: IdeaAnswer[];
  choices: Record<string, boolean>;
  edits: IdeaEdits;
}

/** Where Forma's Claude Code marketplace is (`.claude-plugin/marketplace.json`). */
const PLUGIN_REPO = "shlokrj/visualizing-spec";

type Agent = "claude" | "codex" | "vscode" | "cursor";
const AGENTS: { id: Agent; label: string }[] = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "vscode", label: "VS Code" },
  { id: "cursor", label: "Cursor and others" },
];

/** A command or a config to copy, with its own button. */
function CopyLine({ text, label, shown }: { text: string; label: string; shown?: string }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  useLayoutEffect(() => setState("ready"), [text]);
  useEffect(() => {
    if (state === "ready") return;
    const t = setTimeout(() => setState("ready"), 2400);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <div className="connect-line">
      <pre aria-label={label}>
        <code>{shown ?? text}</code>
      </pre>
      <button
        type="button"
        className="btn"
        onClick={() =>
          void (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error())).then(
            () => setState("copied"),
            () => setState("failed"),
          )
        }
      >
        <span aria-live="polite">
          {state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}
        </span>
      </button>
    </div>
  );
}

/** Copies the link, once it is made. */
function CopyButtonLine({ text, ink }: { text: string | null; ink: boolean }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  useEffect(() => {
    if (state === "ready") return;
    const t = setTimeout(() => setState("ready"), 2400);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <button
      type="button"
      className={ink ? "btn btn-ink" : "btn"}
      disabled={!text}
      onClick={() =>
        void ((text && navigator.clipboard?.writeText(text)) || Promise.reject(new Error())).then(
          () => setState("copied"),
          () => setState("failed"),
        )
      }
    >
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy the link"}
      </span>
    </button>
  );
}

const shellQuote = (p: string) => (/^[\w./~-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

/**
 * Hooks the idea up to the user's coding agent (decision 045): on this computer, starts it in a
 * folder Forma connects the agents in; anywhere, the lines that connect each agent by hand.
 */
export function ConnectAgent({
  open,
  onClose,
  idea,
  hosted,
  folder,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  /** The folder it was started in before, if it was. */
  folder?: string;
  onStarted: (root: string) => void;
  idea: IdeaToStart;
  hosted: boolean;
}) {
  const [lines, setLines] = useState<ConnectPayload | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [agent, setAgent] = useState<Agent>("claude");
  const [started, setStarted] = useState<StartPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The folder picked, to write over the idea in it when asked to.
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    if (!open || lines) return;
    fetchConnect().then(setLines, (err: unknown) =>
      setFailed(err instanceof Error ? err.message : String(err)),
    );
  }, [open, lines]);

  const start = async (folder: string, replace = false) => {
    setError(null);
    setBusy(true);
    try {
      const done = await startIdea(folder, idea, replace);
      setStarted(done);
      onStarted(done.root);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const pickAndStart = async () => {
    setError(null);
    let at: string | null = null;
    try {
      at = (await pickFolder()).path;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    if (!at) return;
    setPicked(at);
    await start(at);
  };
  const taken = Boolean(error && picked && /already an idea/.test(error));

  // The idea in a link, made here, so no server sees it; and the same, as a file.
  const [link, setLink] = useState<string | null>(null);
  const handoff = JSON.stringify(idea);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setLink(null);
    const h = makeHandoff(JSON.parse(handoff) as IdeaToStart);
    void encodeIdea(h).then((code) => live && setLink(ideaLink(location.origin, code)));
    return () => {
      live = false;
    };
  }, [open, handoff]);
  const download = () => {
    const h = makeHandoff(JSON.parse(handoff) as IdeaToStart);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(h, null, 2)], { type: "application/json" }),
    );
    const a = Object.assign(document.createElement("a"), { href: url, download: "idea.json" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const line = lines?.[agent] ?? "";
  const root = started?.root ?? folder;

  return (
    <Dialog open={open} onClose={onClose} title="Connect your agent" className="connect-dialog">
      <div className="connect-body">
        <p className="connect-lede">
          Your agent reads the idea from Forma, asks you what is still open, and checks the docs it
          writes against the idea until every one is done.
        </p>

        {!hosted && (
          <section className="connect-step" aria-labelledby="connect-start">
            <h3 id="connect-start">Start it in a folder</h3>
            {!root ? (
              <>
                <p>
                  Forma writes the idea into a folder you pick, as <code>.forma/idea.json</code>,
                  and connects Claude Code and VS Code there. An empty folder is best.
                </p>
                <div className="connect-actions">
                  <button
                    type="button"
                    className="btn btn-ink"
                    disabled={busy}
                    onClick={() => void pickAndStart()}
                  >
                    Pick a folder
                  </button>
                  {taken && picked && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void start(picked, true)}
                    >
                      Replace the idea there
                    </button>
                  )}
                </div>
                {error && (
                  <p className="connect-error" role="alert">
                    {error}
                  </p>
                )}
              </>
            ) : (
              <>
                {started ? (
                  <ul className="connect-wrote">
                    {started.wrote.map((w) => (
                      <li key={w.file} className={w.state === "kept" ? "is-kept" : undefined}>
                        <code>{w.file}</code>
                        <span>
                          {w.state === "kept" ? `Left alone. ${w.note ?? ""}` : `For ${w.for}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    Started in <code>{root}</code>.
                  </p>
                )}
                <p>
                  Open your agent there, and ask it to write the docs for this idea. This page
                  follows the folder as it writes.
                </p>
                <CopyLine
                  label="Open Claude Code in the folder"
                  text={`cd ${shellQuote(root)} && claude`}
                />
              </>
            )}
          </section>
        )}

        <section className="connect-step" aria-labelledby="connect-share">
          <h3 id="connect-share">{hosted ? "Take it to your computer" : "Share it"}</h3>
          <p>
            A link that carries the idea itself, so no server sees it. Whoever opens it gets this
            form, with your answers and the files you picked.
          </p>
          <div className="connect-actions">
            <CopyButtonLine text={link} ink={hosted} />
            <button type="button" className="btn" onClick={download}>
              Download idea.json
            </button>
          </div>
          {hosted && lines?.works && link && (
            <>
              <p>Then start it in an empty folder, and open your agent there:</p>
              <CopyLine
                label="Start the idea in this folder"
                text={`npx -y giveitforma start '${link}'`}
                shown={`npx -y giveitforma start '${link.slice(0, 48)}…'`}
              />
            </>
          )}
        </section>

        <section className="connect-step" aria-labelledby="connect-by-hand">
          <h3 id="connect-by-hand">{hosted ? "Connect your agent" : "Or connect it by hand"}</h3>
          {failed ? (
            <p className="connect-error" role="alert">
              {failed}
            </p>
          ) : !lines ? (
            <p className="connect-wait">Getting the lines…</p>
          ) : hosted && !lines.works ? (
            <p>
              Connecting an agent needs Forma on your own computer, which isn&rsquo;t released yet.
              For now, copy the prompt and paste it into your agent.
            </p>
          ) : (
            <>
              <div className="connect-agents" role="group" aria-label="Agent">
                {AGENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={agent === a.id}
                    onClick={() => setAgent(a.id)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <p className="connect-where">
                {agent === "claude" && "Run it once, in the project's folder."}
                {agent === "codex" && "Run it once; Codex's app and IDE extension share it."}
                {agent === "vscode" && (
                  <>
                    Put it in <code>.vscode/mcp.json</code> in the project&rsquo;s folder.
                  </>
                )}
                {agent === "cursor" && (
                  <>
                    Cursor reads it from <code>.cursor/mcp.json</code>; most others take the same
                    lines.
                  </>
                )}
              </p>
              <CopyLine
                text={line}
                label={`${AGENTS.find((a) => a.id === agent)?.label ?? ""} setup`}
              />
              {lines.local && (
                <p className="connect-note">These run Forma from its folder on this computer.</p>
              )}
              {agent === "claude" && !lines.local && (
                <p className="connect-note">
                  Or install Forma&rsquo;s plugin, which adds skills to write, check and build from
                  the docs: <code>/plugin marketplace add {PLUGIN_REPO}</code>, then{" "}
                  <code>/plugin install forma@forma</code>.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}
