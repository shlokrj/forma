# Roadmap

Phases build on each other. Each phase should ship something usable on its own.

## Phase 0: foundations

- [x] Choose the stack and set up the repo (TypeScript, lint, format, test)
- [x] Ingestion: local folder → list of Markdown files
- [x] Ingestion: GitHub repo URL → list of Markdown files
- [x] Markdown parser that keeps source anchors (file + line range)
- [x] Sample repos as fixtures (small, medium, messy)

**Exit:** `forma ./some-repo` prints a structured dump of every doc and its sections.

## Phase 1: doc map (read-only visualization)

- [x] Classify documents (spec, plan, roadmap, design system, progress, ADR, agent instructions)
- [x] Graph of documents and the explicit links between them
- [x] Web UI: canvas showing the doc map, click a node to open the source
- [x] Render existing Mermaid blocks inline

**Exit:** Point Forma at a repo and see how its docs connect.

## Phase 2: project model

- [x] Entity extraction (features, components, requirements, tasks, decisions, milestones)
- [x] Cross-document entity resolution (same feature across many files)
- [x] Typed project model with sources and confidence on every node and edge
- [x] Architecture view and dependency graph view
- [x] Timeline view from roadmaps and progress files
- [x] A language model reads docs written any way and finds their features, components, UI, milestones and decisions, each tied to the line that names it

**Exit:** Click "Authentication" and see everything the docs say about it.

## Phase 3: feature workspace

- [x] Feature workspace view (status, requirements, dependencies, tasks, sources)
- [x] Component preview from design-system and spec descriptions
- [x] Automatic choice of the default view per entity type

**Exit:** The "Authentication" workspace from [vision.md](vision.md) works on a real repo.

## Phase 4: verification

- [x] Lightweight code index (files, symbols, routes, config values)
- [x] Match requirements and tasks to code
- [x] Statuses: verified / partial / missing / contradicted / stale doc
- [x] Discrepancy alerts (docs vs code, and docs vs docs)
- [x] Re-run on file change or commit

**Exit:** Forma flags at least one real doc/code mismatch in a real project.

## Phase 5: visual reasoning

- [x] Natural-language questions over the project model
- [x] Impact analysis ("what is affected if I change X")
- [x] Gap analysis ("which requirements aren't implemented")
- [x] Answers shown as highlighted views with file citations

## Phase 6: explain the project

Make a project's architecture clear at a glance and easy to follow for someone new to it. Motion is used to explain: what is being talked about, which way things connect, how a change spreads (decision 010).

- [x] Guided tour of the architecture: step by step from where nothing points in, along what each part uses, with captions that quote and cite the docs
- [x] Changes that spread step by step on the map, and arrows that show their direction
- [x] A home page that says what the docs describe, draws the architecture small and shows where to start
- [x] Architecture as layers: the project's layers in 3D, explained one at a time, since replaced by one part up close (decision 020)
- [x] What to do next: what to fix, what to build next and what is not built, from the docs and the checks
- [x] Open any folder or GitHub repo from the app, and switch between projects without restarting
- [x] Ask in your own words: an agent that looks things up in the docs and code and cites the lines, on a free model
- [x] Answers with no model: a built-in reader that quotes the docs' own lines for any question
- [x] Tours of a feature (from its requirements to the code that builds it) and of the timeline
- [x] Transitions between views that keep your place, so going from a feature to its architecture shows where you went

**Exit:** someone new to a repo can explain its architecture after taking the tour.

## Phase 7: bidirectional sync

- [ ] Edits in views become minimal Markdown patches
- [ ] Diff preview and approval before writing
- [ ] Commit or open a PR from the UI

## Later / maybe

- GitHub App with PR comments ("this PR contradicts spec.md")
- VS Code extension
- Team sharing and hosted workspaces
- Support for non-Markdown sources (Notion, Linear, Google Docs)
