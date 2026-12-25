/**
 * The hand-off in a project folder (decision 045): `.forma/idea.json`, and the agents' MCP config
 * that starts Forma's server there, so any agent opened in the folder finds it by itself.
 * Writes only these files, merging into a config that is there and leaving one it can't read.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HANDOFF_PATH, readHandoff, type IdeaHandoff } from "./handoff.js";

/** The package's name on npm. `forma` there is someone else's. */
export const PACKAGE = "giveitforma";
/** The server's name in an agent's config. */
export const SERVER_NAME = "forma";

export interface ServerCommand {
  command: string;
  args: string[];
}

/**
 * How to start this Forma's MCP server: this very build when it is not an installed package (a
 * checkout, as now), else the published package by name.
 */
export function serverCommand(): ServerCommand {
  const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
  if (existsSync(cli) && !cli.split(path.sep).includes("node_modules"))
    return { command: "node", args: [cli, "mcp"] };
  return { command: "npx", args: ["-y", PACKAGE, "mcp"] };
}

/** The hand-off in a folder, null when there is none, or why it can't be read. */
export async function readHandoffAt(root: string): Promise<IdeaHandoff | null | { error: string }> {
  let text: string;
  try {
    text = await readFile(path.join(root, HANDOFF_PATH), "utf8");
  } catch {
    return null;
  }
  try {
    return readHandoff(JSON.parse(text));
  } catch {
    return { error: `${HANDOFF_PATH} is not valid JSON` };
  }
}

/** Writes through a temporary file, so a reader never sees half of it. */
async function writeWhole(file: string, text: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

export async function writeHandoffAt(root: string, h: IdeaHandoff) {
  await writeWhole(path.join(root, HANDOFF_PATH), JSON.stringify(h, null, 2) + "\n");
}

/** Where each agent reads a project's MCP servers, and under which key. */
const CONFIGS = [
  { file: ".mcp.json", key: "mcpServers", for: "Claude Code" },
  { file: ".vscode/mcp.json", key: "servers", for: "VS Code" },
] as const;

export interface ConfigWritten {
  file: string;
  for: string;
  /** written, or left alone because it can't be read or already has another `forma`. */
  state: "written" | "kept" | "unchanged";
  note?: string;
}

/** Adds Forma's server to each agent's project config, keeping what else is there. */
export async function writeAgentConfigs(
  root: string,
  cmd: ServerCommand = serverCommand(),
): Promise<ConfigWritten[]> {
  const out: ConfigWritten[] = [];
  for (const c of CONFIGS) {
    const file = path.join(root, c.file);
    let config: Record<string, unknown> = {};
    if (existsSync(file)) {
      try {
        const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
          throw new Error("not an object");
        config = parsed as Record<string, unknown>;
      } catch {
        out.push({
          file: c.file,
          for: c.for,
          state: "kept",
          note: "It isn't JSON Forma can read.",
        });
        continue;
      }
    }
    const servers = (
      typeof config[c.key] === "object" && config[c.key] !== null ? config[c.key] : {}
    ) as Record<string, unknown>;
    const entry = { command: cmd.command, args: cmd.args };
    if (JSON.stringify(servers[SERVER_NAME]) === JSON.stringify(entry)) {
      out.push({ file: c.file, for: c.for, state: "unchanged" });
      continue;
    }
    await writeWhole(
      file,
      JSON.stringify({ ...config, [c.key]: { ...servers, [SERVER_NAME]: entry } }, null, 2) + "\n",
    );
    out.push({ file: c.file, for: c.for, state: "written" });
  }
  return out;
}

/** The lines that connect each agent by hand, for the page and the terminal. */
export function connectLines(cmd: ServerCommand = serverCommand()) {
  const quoted = [cmd.command, ...cmd.args].map((a) => (/[\s"'$]/.test(a) ? JSON.stringify(a) : a));
  const line = quoted.join(" ");
  // One line each, so every agent's setup is the same size to copy. VS Code's is added to the
  // user's profile, so it is told the folder it is opened in.
  const vscode = JSON.stringify({
    name: SERVER_NAME,
    command: cmd.command,
    args: [...cmd.args, "${workspaceFolder}"],
  });
  return {
    command: line,
    claude: `claude mcp add ${SERVER_NAME} -- ${line}`,
    codex: `codex mcp add ${SERVER_NAME} -- ${line}`,
    vscode: `code --add-mcp '${vscode.replace(/'/g, `'\\''`)}'`,
    cursor: JSON.stringify({
      mcpServers: { [SERVER_NAME]: { command: cmd.command, args: cmd.args } },
    }),
  };
}
