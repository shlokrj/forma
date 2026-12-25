# The idea section

"I have an idea" is the half of Forma that starts before there is a repo (decision 021). Someone describes what they want to make; Forma gives it form, they settle what they can, and their own coding agent writes the docs. This folder plans where that half goes next.

| File                           | What it covers                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [agent-link.md](agent-link.md) | Hooking an idea straight into a coding agent (Claude Code, Codex, VS Code, Cursor and others): one MCP server, thin wrappers per agent, and a live loop while the agent writes |
| [features.md](features.md)     | Other features worth building for ideas, with why each matters and how big it is                                                                                               |

The plan is phase 9 in [roadmap.md](../roadmap.md), now built, and the main choices are decisions 045 and 046 in [decisions.md](../decisions.md). The sections below are the picture from before it was built, kept for why it was planned; what was built is in [agent-link.md](agent-link.md) and [architecture.md](../architecture.md).

## What there is today

Checked against the code on 2026-12-24, before phase 9.

- **The idea page** (`web/src/components/IdeaPage.tsx`), with five tabs: Overview (the form: what it does, its parts and what uses what), Questions (what is undecided, with likely answers), Files (the Markdown files worth writing, each with what it should cover), Amro (ask about the idea and take up suggestions) and the prompt for the agent, which is always beside the page.
- **The draft stays in the browser** (`localStorage` key `forma.ideas`, `web/src/ideaDraft.ts`): the text, the form, answers, file picks, edits by hand, Amro's chats. The server keeps nothing.
- **The core has no web code** (`src/idea/`): `shape.ts` (a model shapes the idea, or Forma's rules do), `prompt.ts` (the prompt is built by code from the form, never by the model), `files.ts` (which docs, and the shapes Forma's rules read exactly), `conventions.ts` (agent rules such as "commit as me alone"), `edits.ts`, `suggest.ts`.
- **The terminal**: `forma idea "…"` prints the prompt; `--json` prints the form. The help suggests `claude "$(forma idea '…')"`.
- **The hand-off is copy and paste.** The page says "Paste it into your coding agent, in an empty folder. Then see the project it wrote", and "Open the folder" opens what the agent wrote as a project.

## Where it is weakest

1. **The hand-off is one way and one time.** The prompt is pasted once. The agent can't ask Forma anything, and Forma doesn't know what the agent did until the folder is opened by hand.
2. **The idea is stuck in one browser.** It can't move to the folder, to another computer or to the agent without copying text.
3. **It stops at docs.** Once the docs exist, nothing connects the idea to building it, though the project side already knows what to do next and where the docs and the code disagree.
