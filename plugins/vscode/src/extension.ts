/**
 * Forma in VS Code (decision 045): Forma's MCP server for the editor's agent, how many of the
 * idea's docs are written in the status bar, the places the docs and the code disagree in the
 * Problems list, and the idea beside the files. Everything is asked of Forma's own server.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { McpClient, type ToolAnswer } from "./client";
import { pageOf, problemsOf, statusOf, type Brief, type DocsCheck, type Drift } from "./view";

const WAIT_MS = 800;

function serverOf(): { command: string; args: string[] } {
  const c = vscode.workspace.getConfiguration("forma.server");
  return {
    command: c.get<string>("command") || "npx",
    args: c.get<string[]>("args") ?? ["-y", "giveitforma", "mcp"],
  };
}

/** A folder whose own `.vscode/mcp.json` already starts Forma (Forma wrote it) needs no second. */
function connectedAlready(folder: vscode.WorkspaceFolder): boolean {
  try {
    const raw = readFileSync(path.join(folder.uri.fsPath, ".vscode", "mcp.json"), "utf8");
    return Boolean((JSON.parse(raw) as { servers?: Record<string, unknown> }).servers?.forma);
  } catch {
    return false;
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  // The server, for Copilot's agent and any other in the editor.
  const changed = new vscode.EventEmitter<void>();
  ctx.subscriptions.push(
    changed,
    vscode.lm.registerMcpServerDefinitionProvider("forma", {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions: () => {
        const folders = (vscode.workspace.workspaceFolders ?? []).filter(
          (f) => !connectedAlready(f),
        );
        const { command, args } = serverOf();
        return folders.map((f) => {
          const label = folders.length > 1 ? `Forma (${f.name})` : "Forma";
          const d = new vscode.McpStdioServerDefinition(label, command, [...args, f.uri.fsPath]);
          d.cwd = f.uri;
          return d;
        });
      },
    }),
  );

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = "forma.showIdea";
  const problems = vscode.languages.createDiagnosticCollection("forma");
  ctx.subscriptions.push(status, problems);

  let client: Promise<McpClient> | null = null;
  let panel: vscode.WebviewPanel | null = null;
  const root = () => vscode.workspace.workspaceFolders?.[0];
  const connect = () => {
    const folder = root();
    if (!folder) return null;
    if (!client) {
      const { command, args } = serverOf();
      client = McpClient.start(command, [...args, folder.uri.fsPath], folder.uri.fsPath);
      client.catch(() => (client = null));
    }
    return client;
  };
  const restart = () => {
    void client?.then(
      (c) => c.close(),
      () => undefined,
    );
    client = null;
    changed.fire();
    schedule();
  };

  const refresh = async () => {
    const folder = root();
    const ready = connect();
    if (!folder || !ready) return;
    let mcp: McpClient;
    let check: ToolAnswer<DocsCheck>;
    let drift: ToolAnswer<{ drift: Drift[] }>;
    try {
      mcp = await ready;
      [check, drift] = await Promise.all([
        mcp.call<DocsCheck>("check_docs"),
        mcp.call<{ drift: Drift[] }>("doc_drift"),
      ]);
    } catch (err) {
      // Started again at the next change, as the server may have stopped.
      client = null;
      status.text = "$(warning) Forma";
      status.tooltip = `${(err as Error).message}. Set forma.server.command in Settings to run Forma from elsewhere.`;
      status.show();
      return;
    }
    const shown = check.isError ? null : statusOf(check.data ?? null);
    if (shown) {
      status.text = shown.text;
      status.tooltip = shown.tooltip;
      status.show();
    } else status.hide();

    problems.clear();
    const at = (p: string) => vscode.Uri.joinPath(folder.uri, p);
    for (const [file, list] of problemsOf(drift.data?.drift ?? [])) {
      problems.set(
        at(file),
        list.map((p) => {
          const d = new vscode.Diagnostic(
            new vscode.Range(p.line, 0, p.line, Number.MAX_SAFE_INTEGER),
            p.message,
            vscode.DiagnosticSeverity.Warning,
          );
          d.source = "Forma";
          d.relatedInformation = p.related.map(
            (r) =>
              new vscode.DiagnosticRelatedInformation(
                new vscode.Location(at(r.path), new vscode.Position(Math.max(0, r.line), 0)),
                r.message,
              ),
          );
          return d;
        }),
      );
    }

    if (panel) {
      const brief = await mcp.call<Brief>("idea_brief");
      panel.title = brief.data?.name ?? "Idea";
      panel.webview.html =
        brief.isError || !brief.data
          ? `<!DOCTYPE html><p>${brief.text.replace(/</g, "&lt;")}</p>`
          : pageOf(
              brief.data,
              check.isError ? null : (check.data ?? null),
              panel.webview.cspSource,
            );
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh().catch(() => undefined), WAIT_MS);
  };

  // Docs and code both count: a change to either can settle a disagreement or make one.
  const watcher = vscode.workspace.createFileSystemWatcher("**/*");
  const changedFile = (uri: vscode.Uri) => {
    if (!/[\\/](node_modules|\.git|dist|out)[\\/]/.test(uri.fsPath)) schedule();
  };
  ctx.subscriptions.push(
    watcher,
    watcher.onDidChange(changedFile),
    watcher.onDidCreate(changedFile),
    watcher.onDidDelete(changedFile),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("forma.server")) restart();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(restart),
    vscode.commands.registerCommand("forma.showIdea", () => {
      if (panel) return panel.reveal(vscode.ViewColumn.Beside);
      panel = vscode.window.createWebviewPanel(
        "forma.idea",
        "Idea",
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: false, enableCommandUris: ["forma.openDoc"] },
      );
      panel.webview.html = "<!DOCTYPE html><p>Reading the idea…</p>";
      panel.onDidDispose(() => (panel = null));
      void refresh();
    }),
    vscode.commands.registerCommand("forma.check", async () => {
      await refresh();
      await vscode.commands.executeCommand("workbench.actions.view.problems");
    }),
    vscode.commands.registerCommand("forma.openDoc", async (file: string) => {
      const folder = root();
      if (!folder || typeof file !== "string") return;
      const uri = vscode.Uri.joinPath(folder.uri, file);
      try {
        await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.One });
      } catch {
        void vscode.window.showInformationMessage(`${file} isn't written yet.`);
      }
    }),
    {
      dispose: () =>
        void client?.then(
          (c) => c.close(),
          () => undefined,
        ),
    },
  );
  schedule();
}

export function deactivate() {}
