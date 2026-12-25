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
- [x] Ask about what's on screen from any view: Amro, in the corner, explains the part, doc or file in view (decision 030)
- [x] Amro keeps answering when a model fumbles a step or hits a per-minute limit, and reads who did what from the history (decision 036)
- [x] Amro says only what it read: answers are checked against the tool results, and what nothing backs is left out (decision 037)
- [x] Amro is one page for projects and ideas, with a chat each visit and the earlier ones listed (decision 039)
- [x] An idea's Amro settles questions, names the project and writes agent rules from what you tell it, with the usual rules known without a model (decision 040)
- [x] A festive theme, with snow and a hat on Amro (decision 041)

**Exit:** someone new to a repo can explain its architecture after taking the tour.

## Phase 7: from an idea to docs

Forma also starts before there is a repo: describe an idea, see its form, and get a prompt that has a coding agent write the docs (decision 021).

- [x] Shape an idea: what it does, its parts and how they connect, what is undecided; by a model when one is connected, by rules otherwise
- [x] Suggest the Markdown files it needs, each with what it should cover
- [x] One prompt for the user's agent that follows the files picked and the questions answered
- [x] An idea page, reached from the first screen and from an open project
- [x] A home page that says what Forma does and starts an idea or a project, reachable from everywhere
- [x] The same from the terminal: `forma idea "…"`
- [x] Change the form by hand: rename, add or drop a feature or a part
- [x] Suggest what is worth adding, and answer questions about the idea
- [x] Read a project from its code alone: its parts, the imports between them, the services it uses and its stack, with or without docs
- [ ] The same for a project that exists: which docs it is missing, with a prompt to write them from the code

**Exit:** someone with only an idea gets docs from their own agent that Forma can draw when the folder is opened.

## Phase 9: an idea, built with your agent

Comes before phase 8. The idea goes straight to the user's coding agent and stays connected while it writes the docs and, later, while it builds (decision 045). The plan is in [idea/agent-link.md](idea/agent-link.md), and the other features in [idea/features.md](idea/features.md).

- [x] A package name we own on npm, so setup lines never run someone else's `forma`: `giveitforma`, with `forma` kept as the command
- [x] The hand-off file: `.forma/idea.json` in the project folder, from "Start it in a folder" (local), a link or a download (hosted) and `forma idea --start` (terminal)
- [x] `forma mcp`: a stdio MCP server with `idea_brief`, `open_questions` and `check_docs` (and `record_answer`, `project_map`, `shape_idea`)
- [x] "Connect your agent" on the idea page: the exact lines for Claude Code, Codex, VS Code, Cursor and others
- [x] `record_answer`, and the idea page following the folder: files tick off as they are written, the agent's answers appear in Questions
- [x] The idea's map draws itself from the docs as they land, beside the form the idea started with
- [x] A Claude Code plugin and marketplace in this repo: the server and three skills, `idea`, `check` and `build`
- [ ] A VS Code extension: the server, the idea and the map beside the files, docs and code that disagree in the Problems list
- [x] `next_step` and `doc_drift`, so the same link guides the build
- [ ] Talk it through: Amro asks the open questions one at a time
- [ ] What is still vague: the words the idea never pins down, asked about
- [ ] First version and later: each feature placed, and the roadmap the agent writes follows it
- [x] Share an idea by a link that carries it, so the hosted server never sees it

**Exit:** someone with an idea on the site has their own agent writing the docs, with Forma connected, in under two minutes, and watches the files tick off.

## Phase 8: bidirectional sync

- [ ] Edits in views become minimal Markdown patches
- [ ] Diff preview and approval before writing
- [ ] Commit or open a PR from the UI

## Later / maybe

- [x] Private repos: sign in to GitHub (an app, or a token), with one workspace per visitor on a hosted Forma (decision 033)
- [x] Who made what in a group project, and any recent commit to read the repo at (decision 035)

- GitHub App with PR comments ("this PR contradicts spec.md")
- Team sharing and hosted workspaces
- Support for non-Markdown sources (Notion, Linear, Google Docs)
