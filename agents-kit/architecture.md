# Architecture (proposed)

> Status: proposed design. No code has been written yet. Update this file as decisions are made.

## Pipeline overview

```mermaid
flowchart LR
  A[Source<br/>GitHub repo / local folder] --> B[Ingestion]
  B --> C[Markdown parsing]
  C --> D[Semantic extraction]
  D --> E[(Project model)]
  F[Code index] --> G[Verification]
  E --> G
  G --> E
  E --> H[Views]
  H --> I[Interactive workspace]
  I -- edits --> J[Write-back]
  J --> A
```

## Components

### 1. Ingestion

- Inputs: a public or private GitHub repo URL, or a local folder path.
- Collects all `*.md` / `*.mdx` files, plus known agent files (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules/*`, `.github/copilot-instructions.md`).
- Respects `.gitignore` and skips `node_modules`, vendored folders, and similar.
- Keeps file paths and git metadata (last modified, author, commit) for provenance and freshness.

### 2. Markdown parsing

- Parses each file into an AST using a remark/unified-style parser.
- Extracts headings, sections, lists, task checkboxes, tables, code blocks, front matter, links and existing Mermaid blocks.
- Every extracted element keeps a **source anchor** (file, line range) so the UI can link back and write-back can patch precisely.

### 3. Semantic extraction

- **Document classification:** spec, plan, roadmap, design system, progress log, ADR, agent instructions, README, other.
- **Entity extraction:** features, components/services, requirements, decisions, tasks, milestones, UI elements, data stores and external dependencies.
- **Cross-document linking:** merges mentions of the same entity across files (for example "auth", "Authentication", "login flow") into one node.
- Uses a mix of deterministic rules (headings, checkboxes, links, front matter) and an LLM for classification, entity resolution and relationships.
- LLM output is always tied to source anchors. Uncited claims are discarded.

### 4. Project model

A typed graph that is the single source of truth for every view.

| Node type   | Examples                         |
| ----------- | -------------------------------- |
| Feature     | Authentication, Billing          |
| Component   | API server, Postgres, Login page |
| Requirement | "Sessions expire after 24h"      |
| Task        | "Implement password reset" `[ ]` |
| Decision    | ADR-003: use JWT                 |
| Milestone   | v0.2 beta                        |
| Document    | `spec.md`                        |

| Edge type        | Meaning                                                        |
| ---------------- | -------------------------------------------------------------- |
| `describes`      | document → entity                                              |
| `part_of`        | requirement/task/component → feature                           |
| `depends_on`     | component/feature → component/feature                          |
| `implements`     | code location → requirement/task                               |
| `scheduled_in`   | task/feature → milestone                                       |
| `conflicts_with` | claim ↔ claim (docs disagree with each other or with the code) |

Each node and edge carries `sources[]` (file + line range) and `confidence`.

### 5. Code index and verification

- Lightweight code indexing: file tree, symbols, routes, schemas and config values. Not full architecture analysis.
- Matches requirements and tasks to code locations (`implements` edges).
- Produces statuses such as **verified**, **partial**, **missing**, **contradicted** and **stale doc**.
- Runs again on each new commit or file change, so it acts as continuous verification.

### 6. Views

All views are projections of the project model:

| View                 | Best for                                      |
| -------------------- | --------------------------------------------- |
| Architecture diagram | Components and how they connect               |
| Dependency graph     | Impact analysis ("what breaks if I change X") |
| Timeline             | Roadmaps, milestones, progress over time      |
| Workflow / flowchart | Processes, user flows, agent instructions     |
| Component preview    | UI described in design-system or spec docs    |
| Feature workspace    | Everything about one feature in one place     |
| Doc map              | Which files talk about what, coverage gaps    |

The system picks a default view for each entity or document type. Users can switch freely.

### 7. Query layer

- Natural-language questions over the project model ("Which design requirements aren't implemented?").
- Answers come back as a highlighted subgraph or view, with citations to files.

### 8. Write-back (bidirectional sync)

- Edits in a view (rename a node, add a dependency, tick a task, change a status) become **minimal Markdown patches** at the stored source anchors.
- Shown as a diff for approval before writing. Can be committed or opened as a PR.
- Never rewrites whole files or reformats content the user did not touch.

## Tech direction (tentative)

| Area       | Leaning                                                              |
| ---------- | -------------------------------------------------------------------- |
| Language   | TypeScript end to end                                                |
| Frontend   | React + a graph canvas (React Flow or similar)                       |
| Markdown   | unified / remark                                                     |
| LLM        | Claude via the Anthropic API, with structured outputs for extraction |
| Code index | tree-sitter                                                          |
| Storage    | Local-first. The model is cached as JSON per commit.                 |
| Delivery   | Web app first. CLI (`forma ./repo`) and GitHub App later.            |

These are not final. Record real decisions as ADR-style entries in `decisions.md`.
