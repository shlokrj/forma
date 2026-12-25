<p align="center"><img src="docs/logo.svg" width="96" height="96" alt="forma logo"></p>

<h1 align="center">forma</h1>

<p align="center"><a href="https://forma-xni2.onrender.com/"><strong>Open Forma</strong></a></p>

Forma is where a project's idea takes form, and where you can see the form of a project you already have.

## Start from an idea

Write a sentence or two about what you want to make. Forma shows what it's made of, asks what you haven't decided yet, and gives you one prompt for your coding agent (Claude Code, Cursor or any other) to write the project's docs. Open the result in Forma to see it drawn.

## Build it with your agent

Forma can stay connected to your coding agent while it writes the docs and builds from them. Press "Connect your agent" on an idea, or run Forma's server yourself (the `giveitforma` package is not on npm yet; until it is, run `node dist/cli.js` from a checkout in place of `npx -y giveitforma`):

```sh
claude mcp add forma -- npx -y giveitforma mcp     # Claude Code
codex mcp add forma -- npx -y giveitforma mcp      # Codex
npx -y giveitforma start '<link to your idea>'      # start an idea from the site in this folder
```

The agent reads the idea, asks you what is still open, checks the docs it writes against the idea, and then asks Forma what to build next and where the docs and the code disagree. On your own computer, the idea page follows the folder as the agent writes: files tick off and the map fills in.

For Claude Code there is also a plugin, with skills to write, check and build from the docs:

```text
/plugin marketplace add shlokrj/visualizing-spec
/plugin install forma@forma
```

In VS Code, the Forma extension (`plugins/vscode`) gives the editor's agent the same server, shows the idea beside your files, counts the docs in the status bar, and lists where the docs and the code disagree in Problems.

## Start from a repo

Paste a GitHub link: a repo, a folder in it, a branch, or a single commit. Forma reads the Markdown docs and the code beside them, and shows:

- **Docs:** every doc and how they link to each other.
- **Features:** what the product does, with its requirements and the code that builds them.
- **Architecture:** the parts of the system and what uses what, with a guided tour.
- **Timeline:** the roadmap, the progress log, and what to do next.
- **Checks:** where the docs and the code disagree.

In a group project, Forma also shows who worked on what, from the commits. Any recent commit can be opened to see the repo as it was then.

## Ask Amro

Amro is the little blob in the corner. Ask it about whatever is on your screen, in your own words. It answers with the lines it comes from, and checks its answers against what it read before showing them.

## Private repos

Press "Private repo" and sign in with GitHub, choosing just the repos Forma may read. Your repos are then listed in the project box. Access is read-only, only you see what you open, and the copy Forma reads is deleted when you open something else, sign out, or leave for a while.

When a language model helps read docs or answer questions, the text it needs is sent to that model's provider.
