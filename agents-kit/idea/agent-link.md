# Hooking an idea into a coding agent

Status: built (phase 9, decisions 045 and 046): the hand-off file and the link that carries it, `forma mcp` with every tool here, `forma idea --start` and `forma start`, "Connect your agent", the live loop (Files, Questions and the map follow the folder), the Claude Code plugin and the VS Code extension. What is left is outside the code: publishing `giveitforma` on npm and the extension on the Marketplace, and trying the exit with a person.

## The goal

Today an idea reaches an agent by copy and paste, once. The aim is a link that stays open: the agent can read the idea, ask Forma what is still undecided, record what the user settles in the chat, check the docs it wrote against what Forma expects, and later ask what to build next. Forma, in turn, shows the docs arriving as the agent writes them.

**Exit:** someone with an idea on the site has their own agent writing the docs, with Forma connected, in under two minutes, and watches the files tick off on the idea page.

## One server, every agent

Every agent worth supporting speaks MCP (the Model Context Protocol), so Forma ships one MCP server and a thin wrapper per agent, not one integration each.

- **Claude Code** reads a project's `.mcp.json`, takes servers with `claude mcp add`, and has plugins that can bundle an MCP server with skills and hooks.
- **Codex** takes servers with `codex mcp add <name> -- <command>` or a `[mcp_servers.<name>]` table in `~/.codex/config.toml` (or a project's `.codex/config.toml`, in trusted projects). Its CLI, IDE extension and app share that file. It reads `AGENTS.md`.
- **VS Code** (Copilot's agent mode) reads servers from a workspace `.mcp.json` (newer) or `.vscode/mcp.json`, and an extension can register one with the `mcpServerDefinitionProviders` contribution point.
- **Cursor, Windsurf and others** take MCP servers from their own config files.

Sources: [Codex MCP](https://developers.openai.com/codex/mcp), [Claude Code plugins reference](https://code.claude.com/docs/en/plugins-reference), [VS Code MCP servers](https://code.visualstudio.com/docs/agent-customization/mcp-servers), [VS Code MCP extension guide](https://code.visualstudio.com/api/extension-guides/ai/mcp). Check them again before building: these change often.

## 1. The idea leaves the browser: the hand-off file

The draft has to live somewhere the agent can reach. Forma writes it into the project folder as `.forma/idea.json`: the idea in the user's words, the form, answers, file picks, edits and rules, plus a version number. It is not a doc. It is the hand-off record, and once the docs exist they are the source of truth (decision 001), not this file.

How it gets there, depending on where the user is:

| Where                                       | How the idea reaches the folder                                                                                                                                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forma on their own computer (`forma serve`) | "Start it in a folder": pick a folder (the picker exists, `/api/pick-folder`), and Forma writes `.forma/idea.json` and a `.mcp.json` that starts Forma's server. Any agent opened in that folder finds Forma by itself.                                                                 |
| The hosted site                             | "Take it to your agent" gives one command to run in an empty folder. The draft travels in the link's fragment (after `#`), which browsers never send to a server, so the hosted Forma still keeps nothing. If the link is too long to paste, offer a download of the same file instead. |
| The terminal                                | `forma idea "…" --start` shapes the idea and writes the same two files into the current folder.                                                                                                                                                                                         |

Then the page shows the line to start each agent there (`claude`, `codex`, "open the folder in VS Code").

## 2. The MCP server: `forma mcp`

A stdio server, started in the project folder. It uses `src/idea/`, the scan and the code reader as they are, so the answers match the web app's. It reads the folder, writes only inside `.forma/`, and needs no network unless a model is configured, as for Ask today.

### Tools

| Tool             | What it gives the agent                                                                                                                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `idea_brief`     | The idea, its form, what is settled, the rules, and the files to write, each with what it should cover and the shape Forma reads exactly. The same content as the prompt, as data.                                                      |
| `open_questions` | What is still undecided, with likely answers, so the agent can ask the user in the chat instead of guessing.                                                                                                                            |
| `record_answer`  | The agent records what the user settled in the chat. It goes into `.forma/idea.json`, and the idea page shows it.                                                                                                                       |
| `check_docs`     | Scans the folder: which planned files exist, which are missing, which Forma can't read in the shape asked for (with the line), and what the docs state that the form didn't expect. The agent's checklist, and how it knows it is done. |
| `shape_idea`     | Shapes a new idea from text, for someone who starts in the agent rather than on the site.                                                                                                                                               |
| `project_map`    | The map Forma draws of the docs so far, as Mermaid, which agents can show.                                                                                                                                                              |
| `next_step`      | Built: what to build next, from the roadmap and the docs checked against the code, as the Timeline's "What to do next" does.                                                                                                            |
| `doc_drift`      | Built: where the docs and the code disagree, with both lines, as Checks does.                                                                                                                                                           |

### Prompts and resources

- MCP prompts become slash commands in clients that support them: `start` (write the docs for this idea), `check` (check the docs against the idea), `next` (later).
- Resources: `forma://idea` (the hand-off file) and `forma://prompt` (the prompt as text), for clients that read resources rather than call tools.
- Where a client supports MCP elicitation, `open_questions` can ask the user directly. Elsewhere the agent asks in the chat.

### Rules it keeps

- **No information beats wrong information.** `check_docs` says what it read and where. When it can't tell, it says so.
- **The prompt is still built by code.** The server never asks a model to restate the idea.
- **Nothing leaves the computer** unless a model is configured, and the server says which provider before it sends anything.

## 3. The live loop

With Forma running locally and watching the folder (watching and live events exist already, `src/server/watch.ts`, `/api/events`), the idea page becomes the agent's progress:

- Each file in Files ticks off as it appears, and turns amber if Forma can't read it in the shape asked for, with the line.
- The map on Overview draws itself from the docs as they land, next to the form the idea started with, so the user sees where the agent followed the idea and where it didn't.
- Answers recorded by the agent appear in Questions, marked as settled in the agent's chat.
- When every picked file is written and readable, the page offers to open the folder as a project.

On the hosted site there is no folder to watch, so this needs Forma on the user's own computer. The page should say that plainly rather than show an empty progress view.

## 4. A wrapper per agent

| Agent                    | What we ship                                                                                                                                                                                                                                                                                                                                           | How it is installed                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Claude Code              | A plugin in this repo: `.claude-plugin/plugin.json`, an `.mcp.json` that starts the server, and two skills, `idea` (shape an idea and write its docs, asking Forma's open questions) and `check` (check the docs against the idea, then fix what is off). Optional, off by default: a hook that runs `check_docs` after Markdown edits.                | `/plugin marketplace add <owner>/forma`, then install from it. Or just the server: `claude mcp add forma -- <command>`. |
| Codex                    | Nothing extra: the server, and the `AGENTS.md` the brief has the agent write, which Codex reads.                                                                                                                                                                                                                                                       | `codex mcp add forma -- <command>`, or the `.codex/config.toml` lines on the idea page.                                 |
| VS Code                  | An extension that registers the server (`mcpServerDefinitionProviders`) and adds what only an editor can: a panel with the idea and the map beside the files, "3 of 6 docs written" in the status bar, and the places where docs and code disagree as problems in the Problems list, at their lines (every claim keeps its source line, decision 002). | The Marketplace. Without it, the `.mcp.json` Forma writes already works.                                                |
| Cursor, Windsurf, others | The config lines for each, on the idea page.                                                                                                                                                                                                                                                                                                           | Copy, paste.                                                                                                            |

The idea page gets a "Connect your agent" panel with one tab per agent, each with the exact lines and a "Copy" button.

## 5. Milestones

1. **Hand-off and read tools.** `.forma/idea.json`, "Start it in a folder", `forma mcp` with `idea_brief`, `open_questions`, `check_docs`; the "Connect your agent" panel. Tested by driving the server over stdio, as the CLI tests drive the CLI.
2. **Write-back and the live loop.** `record_answer`; Files, Questions and the map following the folder as the agent writes.
3. **Packaging.** The Claude Code plugin and marketplace, the Codex and Cursor lines, the VS Code extension with the server and the panel.
4. **From docs to building.** `next_step` and `doc_drift`, so the same link guides the build and keeps the docs honest.

## Open questions

1. **The package name** (settled): `giveitforma`, since `forma` on npm belongs to someone else (version 0.2.0, checked 2026-12-24). It isn't published yet, so until it is, the lines from a hosted Forma (`npx -y giveitforma mcp`) won't work, and the lines from a local Forma use this checkout's own path.
2. **Should `.forma/idea.json` be committed?** Committed, the idea travels with the repo and teammates see where it began. Ignored, it stays private. Proposal: commit it, and say so where the file is written.
3. **Long links** (settled): both. A shaped idea makes a link of about 3,300 characters, fine to paste into a chat or a terminal; the download is there for anything longer.
4. **Who owns the idea once the folder exists?** Proposal: the folder. The browser draft points at the folder, and changes on the page write to `.forma/idea.json`.
5. **The hook.** Does running `check_docs` after every Markdown edit help, or just add noise? Try it before turning it on for anyone.
