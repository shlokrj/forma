# Vision

## One-liner

An interactive visual workspace that turns a project's Markdown documentation into a living model of the project. It connects architecture, design, requirements and implementation in one place.

Think **Figma for software specifications**: the source files stay plain Markdown, and the workspace understands how they relate to each other and to the code.

## The problem

Software projects keep a lot of their knowledge in Markdown: READMEs, specs, plans, roadmaps, design systems, progress logs, ADRs and agent instruction files (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules`, and so on). Today that knowledge is:

- **Fragmented.** One feature, like authentication, is described across six files that nothing links together.
- **Flat.** Text is a poor medium for architecture, dependencies, timelines and UI.
- **Stale.** Docs drift away from the code, and nobody notices until someone acts on a wrong doc.
- **One-way.** Diagrams generated from docs are throwaway outputs. Editing them does not update the docs.

## What we are building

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
| Cross-document intelligence     | Understands how specs, plans, roadmaps, design systems and progress files relate to each other.                                      |
| Multiple visual representations | Picks the right form for each piece of information: architecture diagram, component preview, dependency graph, timeline or workflow. |
| Continuous verification         | Compares what the docs claim with what is implemented, and flags differences.                                                        |
| Bidirectional sync              | Edits made in a visual view are written back to the source Markdown.                                                                 |

None of these is new on its own. The bet is on the **combined experience** and the **semantic engine** underneath it.

## Core principles

1. **Zero workflow changes.** No proprietary spec format, no new IDE, no hand-maintained diagrams, no switching coding agents. The user's existing Markdown is the input.
2. **One project, many perspectives.** Architecture, product requirements, UI design, progress and agent instructions are views of the same underlying model.
3. **Visual reasoning, not just rendering.** Answer questions like _"Which features are affected if I change the database?"_ or _"Which design requirements are not implemented yet?"_, show the answer visually, and cite the source files.
4. **Markdown stays the source of truth.** Forma reads from the files and writes back to them. It never locks content into its own store.
5. **Every claim is traceable.** Every node, edge and status in the UI links back to the file and line it came from.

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

- **Solo developers and small teams** who write specs and plans in Markdown, often together with AI coding agents.
- **Developers onboarding** onto an unfamiliar repo who want the big picture quickly. Forma should make a project's architecture clear and easy to follow, walking them through it with motion that shows what connects to what.
- **Tech leads and PMs** who want to see progress and drift without reading every file.
- **AI-agent-heavy workflows**, where `AGENTS.md`, plans and task files multiply quickly and become hard to follow.

## Non-goals (for now)

- Replacing Markdown with a custom spec format.
- Being a general diagramming tool.
- Being a full code-architecture analyzer like CodeBoarding. Code analysis is used only to check the docs.
- Project management features such as assignees, sprints or tickets.
