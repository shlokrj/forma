# Forma for VS Code

Your idea beside your files, with Forma connected to the agent in your editor.

- **Forma's server** for the editor's agent (Copilot's agent mode and others): it reads the idea, asks you what is open, checks the docs it writes, and says what to build next. Folders where Forma already wrote `.vscode/mcp.json` keep that one.
- **The docs, as they are written:** the status bar counts the docs your idea asked for that are written as asked. Click it for the idea.
- **The idea beside your files** (Forma: Show the idea): what it is, its parts and what uses what, what it does, what is still open, and each doc with where it stands.
- **Where the docs and the code disagree**, in the Problems list at the doc's line, with what the code says linked beside it (Forma: Check the docs against the code).

Start an idea on Forma's site and press "Connect your agent", or run `npx -y giveitforma start '<link>'` in an empty folder, then open the folder here.

## Settings

Forma's server is the `giveitforma` package, started with `npx`. To run it from a checkout of Forma instead, set `forma.server.command` to `node` and `forma.server.args` to `["/path/to/forma/dist/cli.js", "mcp"]`.

Nothing leaves your computer unless you connect a language model to Forma.
