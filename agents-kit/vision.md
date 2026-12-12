# Vision

## One-liner

The one place where a project's idea takes form and stays understandable. Forma helps turn a rough idea into the Markdown docs a coding agent can build from, and turns a project's Markdown into a living model that connects architecture, design, requirements and implementation.

Think **Figma for software specifications**: the source files stay plain Markdown, and the workspace understands how they relate to each other and to the code.

## The problem

Forma works on two ends of the same problem.

**Before there is a project**, the idea is a few sentences in someone's head. Coding agents build from docs, and a thin prompt gets a thin result: the agent guesses what was never said. Most people don't know which docs are worth writing, what belongs in each, or what they have left undecided.

**Once there is a project**, the knowledge is there but hard to see. Software projects keep a lot of their knowledge in Markdown: READMEs, specs, plans, roadmaps, design systems, progress logs, ADRs and agent instruction files (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules`, and so on). Today that knowledge is:

- **Fragmented.** One feature, like authentication, is described across six files that nothing links together.
- **Flat.** Text is a poor medium for architecture, dependencies, timelines and UI.
- **Stale.** Docs drift away from the code, and nobody notices until someone acts on a wrong doc.
- **One-way.** Diagrams generated from docs are throwaway outputs. Editing them does not update the docs.

## What we are building

### From an idea to docs

The user describes what they want to make, in their own words. Forma:

1. Shows the **form of the idea**: what it does, the parts it needs and how they connect, and what is still undecided.
2. Suggests the **Markdown files** worth writing for this project, with what each should cover, and leaves out the ones it doesn't need.
3. Writes **one prompt** for the user's own coding agent (Claude Code, Cursor, Codex or any other) that makes those files.
4. Reads the result: the files are asked for in shapes Forma understands, so opening the folder afterwards shows the project.

Forma writes the prompt, not the docs and not the code. The agent the user already has does the writing, in the user's repo.

### From docs to understanding

Forma takes a GitHub repo or a local folder as input. It:

1. Finds and parses every Markdown file.
2. Builds one **project model** from them: features, components, requirements, decisions, tasks and dependencies, plus the links between them.
3. Shows that model through **several views**: architecture diagram, dependency graph, timeline, workflow, component preview and feature workspace.
4. **Checks** what the docs say against what the code actually does.
5. Eventually lets users **edit the visuals** and writes the changes back to the Markdown.

## What makes it different

Turning Markdown into diagrams already exists (Mermaid, or any LLM). Forma differs in treating the docs as **one connected representation of the project**, not a pile of separate files.

| Differentiator                  | What it means                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Both ends of a project          | The same place helps an idea become docs, then shows what those docs describe and whether the code follows them.                     |
| Cross-document intelligence     | Understands how specs, plans, roadmaps, design systems and progress files relate to each other.                                      |
| Multiple visual representations | Picks the right form for each piece of information: architecture diagram, component preview, dependency graph, timeline or workflow. |
| Continuous verification         | Compares what the docs claim with what is implemented, and flags differences.                                                        |
| Bidirectional sync              | Edits made in a visual view are written back to the source Markdown.                                                                 |

None of these is new on its own. The bet is on the **combined experience** and the **semantic engine** underneath it.

## Core principles

1. **Zero workflow changes.** No proprietary spec format, no new IDE, no hand-maintained diagrams, no switching coding agents. The user's existing Markdown is the input, and for a new idea the output is a prompt any agent can take and plain Markdown files.
2. **One project, many perspectives.** Architecture, product requirements, UI design, progress and agent instructions are views of the same underlying model.
3. **Visual reasoning, not just rendering.** Answer questions like _"Which features are affected if I change the database?"_ or _"Which design requirements are not implemented yet?"_, show the answer visually, and cite the source files.
4. **Markdown stays the source of truth.** Forma reads from the files and writes back to them. It never locks content into its own store.
5. **Every claim is traceable.** Every node, edge and status in the UI links back to the file and line it came from.
6. **The idea stays the user's.** Forma separates what the user said from what it suggests, and asks about what is undecided instead of deciding it quietly.

## The target experience

The user clicks a feature, say **Authentication**, and gets one workspace:

```
Authentication                                   In progress
─────────────────────────────────────────────────────────────
Implementation   75%     Requirements  8 (6 verified)
Dependencies     3 (1 unresolved)

Design preview           Implementation
┌──────────────────┐     ✔ Login endpoint
│ Welcome back     │     ✔ Session storage
│ [Email address]  │     ✔ Login interface
│ [Password]       │     ✘ Password reset
│ [ Sign in ]      │
└──────────────────┘

⚠ Documentation discrepancy: session expiration policy
  (spec.md says 24h, auth/session.ts uses 7d)
```

Sources: `spec.md`, `design-system.md`, `roadmap.md`, `progress.md`, `architecture.md` and the code.

## Who it is for

- **People with an idea and a coding agent** who want to start from clear docs instead of a one-line prompt.
- **Solo developers and small teams** who write specs and plans in Markdown, often together with AI coding agents.
- **Developers onboarding** onto an unfamiliar repo who want the big picture quickly. Forma should make a project's architecture clear and easy to follow, walking them through it with motion that shows what connects to what.
- **Tech leads and PMs** who want to see progress and drift without reading every file.
- **AI-agent-heavy workflows**, where `AGENTS.md`, plans and task files multiply quickly and become hard to follow.

## Non-goals (for now)

- Replacing Markdown with a custom spec format.
- Being a general diagramming tool.
- Being a full code-architecture analyzer like CodeBoarding. Code analysis is used only to check the docs.
- Writing the project itself. Forma shapes the idea and hands it to the user's own agent.
- Project management features such as assignees, sprints or tickets.

## Where it could go

- **A Claude Code plugin**, so an idea can be shaped and its docs written without leaving the agent, and an existing project's model can be asked about from there.
- **A VS Code extension**, with the project's maps and checks beside the files.

Both would be other ways into the same core, so what Forma knows lives in `src/` and not in the web page.
