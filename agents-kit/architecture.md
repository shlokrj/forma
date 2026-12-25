# Architecture

> Status: components 1–4 and 6 are built (phases 0–3). Component 5 is built (phase 4), and 7 (phase 5). 8 is still the proposed design. "Built" notes under each component say what the code does today. Update this file as decisions are made.

## Where the code is

| Stage                  | Code                                                                            |
| ---------------------- | ------------------------------------------------------------------------------- |
| Ingestion              | `src/ingest/` (local folders, GitHub clones)                                    |
| Parsing                | `src/parse/markdown.ts`                                                         |
| Classification         | `src/classify/classify.ts`                                                      |
| Doc graph              | `src/graph/docgraph.ts`                                                         |
| Extraction and merging | `src/model/extract.ts`, `src/model/resolve.ts`, `src/model/folders.ts`          |
| Reading by a model     | `src/reader/` (prompt, checks, cache), `src/model/reading.ts` (to candidates)   |
| Code index             | `src/code/` (symbols, routes, config values and imports per language)           |
| Code map               | `src/code/map.ts` (parts, links, services, stack), `web/src/codeModel.ts`       |
| Verification           | `src/verify/` (stated values, file mentions, work against code)                 |
| Ideas                  | `src/idea/` (an idea to its form, the prompt, and the hand-off to an agent)     |
| MCP server             | `src/mcp/server.ts` (`forma mcp`, for the user's coding agent, decision 045)    |
| cli and server         | `src/cli.ts`, `src/format.ts`, `src/server/server.ts`                           |
| Views                  | `web/src/` (doc map, features, architecture, timeline), served by `forma serve` |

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

## From an idea to docs

Before there is a repo, `src/idea/` works on its own (decision 021). Nothing here touches the project model; the files an agent writes come back through ingestion like any others.

```mermaid
flowchart LR
  I[Idea in the user's words] --> S[Shaping<br/>model or rules]
  S --> F[Form of the idea]
  F -- files picked, questions answered --> P[Prompt]
  P --> A[User's coding agent]
  A --> M[Markdown files]
  M --> N[Ingestion]
```

- `shape.ts` asks the model Ask would use, passes to the next when one is used up, and falls back to rules, with the reason in `note`.
- `prompt.ts` holds the instructions and checks the answer: connections only between parts that are there, plain `.md` paths inside the project, limits on every list.
- `rules.ts` and `signals.ts` shape with no model, from what the idea names outright. What it names to rule out ("no accounts") doesn't count.
- `files.ts` lists the files Forma suggests, when, and the outline each should keep to. `idea.test.ts` fills in the outlines and scans them, so a change to the extractor that stops reading one fails.
- `brief.ts` builds the prompt from the form, the picks and the answers. It is pure, so the page rebuilds it on every click.
- The page is `IdeaPage.tsx` at `#/idea?id=…`, which `App` shows whether or not a project is open (no id, or one that is gone, leads home). It is laid out as a project is (decision 024): tabs in the bar (`Tabs.tsx`, shared with `TopBar`) for Overview, Questions (`IdeaQuestions.tsx`, one at a time), Files (`IdeaFiles.tsx`) and Ask (`IdeaAsk.tsx`), kept in the address as `show=`, with the prompt beside them, or as a tab of its own where there is no room. `ideaLayout.ts` places the parts, `ideaDraft.ts` keeps up to 12 ideas in the browser, `promptDiff.ts` finds what a click changed in the prompt.
- What the user changes by hand (`edits.ts`) is kept beside the form and laid over it by `applyEdits`: features and parts by the name Forma gave them, added ones by a key of their own, dropped ones as null. A part uses others by key, so a rename never breaks an arrow, and a new reading of the idea keeps every change.
- Ask (decision 025) has one panel of a fixed size for suggestions and answers. Suggestions come with the form (`suggest.ts` by rules, which the page also uses for ideas from before there were any); `askIdea` in `shape.ts` answers a question with the idea as it stands, and `followed` in `edits.ts` turns a suggestion into an edit and back. The last 8 answers are kept with the idea.
- Changing by hand (decision 026): `twice.ts` gives anything a double-click that says so in its title, `IdeaMap.tsx` handles picking, adding and removing parts, and `IdeaPage` keeps the last 50 states of the edits and choices for undo and redo while it is open. `StartIdea.tsx` holds the box an idea is written in (`IdeaForm`) and the one that edits its words, as `OpenProject.tsx` does for projects (`OpenForm`). `StartDialog.tsx` puts both behind the front page's two doors (`Doors`), in the dialog every bar's name opens (decision 031). `stored.ts` has lists read again when something kept is deleted. `nameOf` in `prompt.ts` splits joined names from a model into words.
- `POST /api/idea` and `POST /api/idea/ask` need no open project and keep nothing. `forma idea "…"` prints the prompt to stdout.

### The hand-off to an agent (decision 045)

An idea can leave the browser for a project folder, where the user's coding agent reaches it through Forma's MCP server.

```mermaid
flowchart LR
  P[Idea page] -- Start it in a folder --> H[.forma/idea.json<br/>.mcp.json, .vscode/mcp.json]
  T[forma idea --start] --> H
  H --> M[forma mcp]
  M <-- stdio --> A[User's coding agent]
  A --> D[Markdown files]
  D --> M
```

- `handoff.ts` is pure: the file's shape (`IdeaHandoff`, checked by `readHandoff`), the brief an agent is given (`briefOf`, the prompt's content as data; `promptOf`, the prompt exactly as the page builds it), recording an answer to a question Forma asked and no other (`withAnswer`), and checking a scan of the folder against the docs asked for (`checkDocs`). A doc is "written" when it is read as the kind asked for and, if it had an outline, Forma finds in it what that kind holds (requirements in a spec, parts in an architecture doc, milestones in a roadmap, decisions in a decision record, components in a design system). `pickedFiles` and `settled` live here, and the web app uses them, so the page and the agent ask for the same files.
- `vague.ts` asks about the words an idea leaves vague (rules, word boundaries, at most three), added to the form by `shapeIdea` after its own questions, so they reach the page, the prompt and the agent alike.
- `folder.ts` reads and writes `.forma/idea.json` (whole, through a temporary file) and adds Forma's server to `.mcp.json` (Claude Code) and `.vscode/mcp.json` (VS Code), merging into what is there and leaving a file it can't read. `serverCommand()` starts this very build when it isn't an installed package, else `npx -y giveitforma mcp`; the package is `giveitforma` on npm, since `forma` there is someone else's. `connectLines()` gives the lines for each agent.
- `src/mcp/server.ts` speaks MCP over stdio, by hand (JSON-RPC 2.0, one message a line, no SDK): tools `idea_brief`, `open_questions`, `record_answer`, `check_docs`, `project_map`, `next_step`, `doc_drift` and `shape_idea` (the build guidance is pure, in `src/idea/build.ts`, from the same scan as the Timeline and Checks views; it needs no idea); prompts `start` and `check`; resources `forma://idea` and `forma://prompt`. `handle` is the whole protocol, so tests call it directly; `serveStdio` moves lines. It writes only inside `.forma/`.
- `GET /api/idea/connect` gives the page the lines (a hosted Forma names the package, not its own path); `POST /api/idea/start` writes the hand-off into a folder the user picked, only on Forma running on their own computer, and never over another idea. Its `works` says whether the lines run yet: on a hosted Forma only once the package is published (`FORMA_PACKAGE_PUBLISHED=1`).
- `POST /api/idea/progress` is the live loop: the idea in a folder and how its picked docs read now (`checkDocs`), with what the agent settled and how far the docs draw the idea (`ideaInDocs`: each part and feature, and the name the docs give it, by words only). Pages asking at once share one scan. The page (`web/src/folderProgress.ts`) asks every 2.5 s while it is in view, keeps the folder on the draft, and adds the agent's answers only to questions not answered on the page (`withFolderAnswers`).
- `src/idea/link.ts` carries a hand-off in a link: its JSON, deflated (`CompressionStream`, in Node and browsers alike), in URL-safe base64 after `#/idea/shared?d=`. The fragment never reaches a server, so a hosted Forma shares ideas without seeing them. `forma start <link | idea.json>` writes it into the current folder; the page (`OpenShared.tsx`) keeps it as one of the browser's ideas, under an id made from the code, so a link opened twice is one idea.
- The Claude Code plugin is `plugins/claude-code/` (manifest, `.mcp.json` starting `npx -y giveitforma mcp`, and the skills `idea`, `check` and `build`), listed by `.claude-plugin/marketplace.json` at the root. `test/plugin.test.ts` keeps the versions, the server command and the tools the skills name in step with the code.
- The VS Code extension is `plugins/vscode/` (CommonJS, built with its own `tsconfig.json` to `out/`). `client.ts` is a small MCP client that starts Forma's server; `view.ts` (pure) turns its answers into the status bar's count, problems and the idea's page (no scripts; docs open through `command:` links); `extension.ts` is the VS Code glue, refreshing 800 ms after a file changes. Its tests start the server from this checkout.
- `web/src/components/ConnectAgent.tsx` is the page's "Connect your agent" panel: "Start it in a folder" on a local Forma (pick a folder, see what was written, copy the line that opens the agent there), and the lines by hand for Claude Code, Codex, VS Code and Cursor. A hosted Forma whose package isn't out says so and points to the prompt instead of showing lines that would fail.

## Components

### 1. Ingestion

- Inputs: a public or private GitHub repo URL, or a local folder path. A GitHub link can name a branch or tag (`/tree/<ref>`, `#ref`) or a commit (`/commit/<sha>`, `/tree/<sha>`); a commit is fetched on its own (`git fetch <sha>`, or a clone without file contents for a short id), read as it was then and never polled.
- Collects all `*.md` / `*.mdx` files, plus known agent files (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules/*`, `.github/copilot-instructions.md`).
- Respects `.gitignore` and skips `node_modules`, vendored folders, test fixtures (decision 017), and similar.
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
- **Built:** extraction is rule-based only, with no LLM yet (decision 006). Each doc kind has its own rules: spec sections and their checkboxes or MUST/SHALL bullets, architecture "Components" sections and Mermaid flowcharts, design-system components and token tables, roadmap milestones, dated progress and changelog entries, and ADRs. Merging uses normalized names (stemming, aliases such as auth → authentication) through a token index. Feature folders (`specs/<name>/`, `.kiro/specs/<name>/`) are one feature each (decision 007). Headings that recur across many specs are treated as template structure, not features.
- **Built, with a model** (decision 019): when the agent's model is connected, `src/reader/` reads each doc rules don't read exactly (not feature folders, logs, changelogs, templates or docs under 30 words) and asks for their features, components, UI, milestones and decisions as JSON, each with a line, many docs to a request (`budgetFor` sizes the batches by provider; a reply that can't be parsed is retried in halves; a daily 429 stops the run). `checkReading` keeps only items a line of the doc names. `extractFromReading` turns them into the same candidates the rules make: anchored to the section, list item or sentence on that line, with requirements and tasks from the list items inside them, and `uses` / `partOf` / `affects` as relations, resolved across docs by name after merging (`nameEdges`). For a doc with a reading, the rules' candidates are kept only for events and Mermaid boxes. Readings are cached on disk (`~/.cache/forma/readings`, or `FORMA_CACHE_DIR`) by doc text, model and `PROMPT_VERSION`. `scan()` takes a lookup of cached readings; the server reads the rest in the background after each scan (`startReading`), rebuilds with `remodel()` (no files read again), and sends `reading` events with progress and a `scan` event with reason `read`. `ScanResult.readBy` names the model.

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

**Built** (`src/model/types.ts`): entity types are feature, requirement, task, component, ui-component, decision, milestone and event. Relation types are `part_of`, `scheduled_in`, `depends_on`, `designed_in`, `decided_by`, `tracks`, `mentions` and `references`. `describes` is covered by each entity's sources. `implements` and `conflicts_with` arrive with verification in phase 4. The model also holds design tokens. Feature and milestone status and progress roll up from checkboxes, from requirements when they are ticked off and from tasks otherwise.

### 5. Code index and verification

- Lightweight code indexing: file tree, symbols, routes, schemas and config values. Not full architecture analysis.
- Matches requirements and tasks to code locations (`implements` edges).
- Produces statuses such as **verified**, **partial**, **missing**, **contradicted** and **stale doc**.
- Runs again on each new commit or file change, so it acts as continuous verification.

Built so far (`src/code/`), the index only:

- Ingestion lists every file the walk does not ignore (`IngestResult.files`), so the index needs no second walk. `scan()` returns the index as `ScanResult.code`; the web payload leaves it out for now.
- Source files are picked by extension (TS/JS, Python, Go, PHP, Ruby, Java, Kotlin, Rust, C#, Swift, the script block of Vue and Svelte files) plus `.env` and `.env.example` files. Minified, generated and declaration files, Blade templates and files over 512 KiB are skipped.
- Each file is read line by line with regexes per language. That is fast and never fails, and it misses declarations spread over several lines.
  - Symbols: functions, classes, interfaces, types, enums, methods and exported constants.
  - Routes: Express/Fastify-style `app.get("/x")`, FastAPI and Flask decorators, Django `path()`, Laravel `Route::get`, Rails, Go muxes, Spring, ASP.NET and Rust attributes, plus file routes from Next.js `app/` and `pages/` and SvelteKit. Parameters are normalized to `:name`.
  - Config values: UPPER_CASE constants in any language, every setting in a config file (named after the file, as in `session.lifetime`), settings with tell-tale names elsewhere (`ttl`, `timeout`, `maxAge`, `limit`, …) and env file entries.
- Values are kept only when they are literals (`src/code/values.ts`): numbers, arithmetic on numbers, strings, booleans, the default of an env lookup (`env('X', 120)`), and durations in library spellings ("7d", `24 * time.Hour`, `timedelta(days=7)`, `Duration.ofDays(7)`, `30.minutes`). The time unit comes from the code or from the name's last word (`_MS`, `Seconds`, `_DAYS`); a bare number keeps no unit.
- Test files (tests, specs, fixtures) give symbols only, since their routes and values exercise the code rather than define it.
- Imports (`src/code/imports.ts`) are kept on each file as written: `import`/`export … from`/`import()`/`require` in TS and JS (and Vue and Svelte scripts), `import` and `from` in Python, Go import blocks, Rust `use` and `mod`, Java and Kotlin `import`, Ruby `require`, PHP `use` and `require`, C# `using`.

The code map (`src/code/map.ts`, decision 028), returned as `ScanResult.codeMap` and sent to the page:

- Parts: non-test files are grouped by folder. The part with the most files, weighted toward the top of the tree, is split by the folder below it, until there are 16 parts or no part holds more than a fifth of the code. A folder that only wraps another (`src/`) is passed through; one small in files and lines is folded into its parent's leftover part ("the rest of"); sample, doc, script and benchmark folders stay whole; `*.config.*` files anywhere form Setup. A small project's top files are parts of their own. A part is named for its folder (`web/src` is Web), or its package's name, and two parts with one name take the folder above ("Legacy app").
- Kinds: web, server, data, command line, background work, shared, infrastructure, setup or module, from the folder's name, then whether most files are components, then routes and entry points.
- Links: each import is matched to a file (relative paths with extensions and index files, `.js` written for `.ts`, tsconfig `paths` and `baseUrl`, workspace package names, Python packages from the repo's roots, Go module paths, Rust `crate::`, `super::`, `mod` and other crates, Java, Kotlin, PHP and C# by path suffix). An import from one part into another adds to the link between them, with up to three example lines. Files imported by the most others are a part's key files.
- Services: imports that stay outside the repo are matched to a table of services by package (Postgres, MySQL, SQLite, MongoDB, Redis, Supabase, Firebase, Stripe, Anthropic, OpenAI, Gemini, AWS, email, Slack, Kafka, job queues, GitHub, sign-in, Sentry, …), and so are docker compose images. An ORM (Prisma, Drizzle, SQLAlchemy, GORM) is drawn as the database it reaches when the code names one.
- Stack: languages by lines, and frameworks from imports and package.json (React, Next.js, Vue, Svelte, Express, Fastify, FastAPI, Django, Flask, Gin, Spring, Rails, …).
- Named by a model (`src/code/describe.ts`, decision 029): after the docs are read, the reading's model gets the map in one request and answers a name and a sentence per part id, and one for the project. `checkWords` keeps only real ids and short, unique names that are not paths; the answer is cached under `code-words/` by the request and model. The server keeps it beside the open project and applies it (`applyWords`) to every payload as `CodePart.title` and `summary` and `CodeMap.about` and `describedBy`, and tells open pages with a scan event (reason `described`).
- On the page (`codeModel.ts`), parts and services become components with `attrs.origin = "code"` and links become `depends_on` relations citing the import line, so the architecture view, Up close, the tour and change impact draw them unchanged; `kindOfEntity` (kinds.ts) gives their label and swatch by kind.

Verification (`src/verify/`, decision 008):

- `scan()` returns `verification`: a list of findings, each with a status (verified, partial, missing, contradicted, stale), the doc line it checked, the evidence (other doc lines, or code), a one-line message and a confidence.
- Claims (`claims.ts`) are amounts stated in docs: a table row whose value cell is an amount ("Session expiry | 24 hours"), or an amount in a sentence ("expire after **7 days**", "5 failed attempts"). Amounts are normalized: seconds for time, bytes for size, counts with the noun they count. Changelogs, progress logs and roadmaps are skipped, since they describe other times.
- Concepts (`text.ts`): words from identifiers and prose are split, stemmed and folded into concepts, so "Session expiry", "sessions expire" and `SESSION_TTL_SECONDS` share {session, lifetime}. Some concepts are measures (lifetime, timeout, attempts, max, min, length, …); a claim needs one.
- Doc-vs-doc conflicts (`docs.ts`): two claims that measure the same thing on mostly the same subject with different amounts.
- Against the code (`code.ts`):
  - Values: a claim against the config values that set the same thing (same key, or the same measure and subject; a count must name what it counts). Units come from the code or the setting's name; a bare number is tried in seconds, milliseconds, minutes, hours and days, with lower confidence. Agreeing gives verified, disagreeing contradicted.
  - File paths: paths named in list items and paragraphs are looked up among the repo's files (also relative to the doc, and as the end of a longer path). A ticked task whose file is not there is **missing**; prose naming a file that is not there is **stale**, in living docs only (not agent tooling folders or feature folders, and not logs, databases or keys, which appear at runtime). Unticked tasks, ticked deletions and renames, placeholders and paths outside the repo's top folders are not checked. A file in the same folder with nearly the same name, or the same name renumbered, is offered as a likely rename.
  - Work: requirements and tasks are matched to the one source file that shares most of their words, weighted by rarity (words the code never uses count half). Tests and agent tooling folders (`.specify/`, `.claude/`) are left out, and so are activities ("Run …", "Verify …"). This gives verified or partial, never an alert (decision 008).
- Running again (`src/server/watch.ts`): `forma serve` watches a local folder (commits and checkouts show up as changes to `.git/HEAD` and refs) and scans again 400 ms after the last relevant change; files the scan ignores do not count. For a GitHub source on a branch it asks the branch's head with `git ls-remote` every 2 minutes and scans again on a new commit. Open pages hear about it over server-sent events (`/api/events`), reload the data and say what changed. `--no-watch` turns it off.
- Choosing a folder (`POST /api/pick-folder`, `pickFolder.ts`): a page cannot learn a folder's path, so the server opens the system's own dialog (`osascript` on macOS, PowerShell's folder browser on Windows, `zenity` or `kdialog` on Linux) and returns the path, which the page then opens. Same checks as `/api/open`.
- History (decision 035): `src/ingest/history.ts` reads a project's last 500 commits (`readHistory`) into commits, people and, for each file, who changed it how often (`historyOf`); for GitHub it fetches commits and trees into a temp bare repo. The workspace keeps one per version of the source and serves it as `/api/history`; `loginsOf` in `githubAuth.ts` adds usernames from GitHub. In the page, `people.ts` asks once per source and shares it through `HistoryContext`; `isGroup` decides whether to show anyone, `whoChanged` shares a set of files' changes out, and `filesFor` picks the files that stand for an entity. `People.tsx` has faces, names and `WhoWorked` (in `EntityDetails` and the features rail); the overview's `Team` and `VersionLine` are in `OverviewView.tsx`, and `Versions.tsx` is the commit list that opens a version.
- Workspaces and private repos (decision 033): `serve` builds the open project's state in `makeWorkspace` (the project, readings, watcher, event clients, kept commits and the GitHub sign-in). On a computer there is one; a hosted server keeps one per visitor through `sessions.ts` (a random id in an HttpOnly cookie, ended after 45 minutes away or when 40 are held). `githubAuth.ts` signs visitors in through a GitHub App (`/api/github/sign-in` and `/callback`, with a one-time state) or a pasted token (`POST /api/github/token`), refreshes and revokes app tokens, and asks whether a repo is private. `gitEnv` in `ingest/github.ts` hands the token to git as a github.com header in its environment. In the page, `github.ts` holds who is signed in (never the token), `PrivateRepos.tsx` is the sign-in box, the project box's "Private repo" button opens it, Settings has a GitHub row, and a private project's name has a lock. Signed in, `/api/github/repos` (`reposOf`, decision 034) lists what the sign-in can read, kept a minute in the workspace; `useRepos` in `github.ts` asks for it, and again when the tab comes back after 20 s; the project box shows it as "Your repositories", changed last first, beside "Recent" (what was opened, saying when), each narrowed by what is typed (`reposToOffer`, `recentToOffer`). A hosted sign-in is also kept sealed in an HttpOnly cookie (`keep.ts`, decision 038): `workspaceOf` puts it back into a workspace that has none, renews it if due, and rewrites the cookie when it changed. `cantRead` says why a repo couldn't be opened, for the visitor's sign-in.
- Opening another project (`POST /api/open`): `forma serve` with no path starts with nothing open; `/api/scan` answers 404 with `code: "no-project"` and the page shows the home page, where you type a GitHub URL or a folder (`OpenForm` in `OpenProject.tsx`). One logo stays throughout: `withTransition` (`web/src/transition.ts`) wraps the change to and from reading, and the change to the app, in a view transition, and the reading mark and the bar's mark share `view-transition-name: forma-mark`, so the browser glides one into the other. A transition can name its kind (`withTransition(change, "arrive")`), set as a `vt-<kind>` class on the page while it runs, so CSS times that one transition apart from the rest. The project name in the bar opens the same form in a dialog (`StartDialog`, with an idea one door away), with the last six projects kept in the browser. The server scans the new source, swaps it in, restarts watching, tells open pages over `/api/events` (reason `opened`) and removes the old clone. Scans run one at a time, and a rescan that finishes after a switch is dropped. The endpoint takes JSON only (a cross-site form cannot send it without a preflight), refuses a foreign `Origin` and inputs over 500 characters, and the server still binds to `127.0.0.1` (decision 014). Stopping in the page ends the request, and the server then leaves the open project as it was.

### 6. Views

The Architecture view reads from the docs or the code (decision 028): a Docs | Code switch beside Map | Up close, kept in the address as `from=code`. A picked part says what it is on the other side (`counterpart.ts`: shared word starts, short names such as db, and code paths the docs mention) and opens it there. Picking a part frames it with the parts it touches directly, and when those are too far apart to read, centres it at 0.8 instead of zooming out; past eight parts in a change's reach, only its own arrows light up. The map copies as Mermaid (`mapMermaid.ts`), with GitHub links for a GitHub project. A project whose docs name no parts opens on the code; one with no docs at all opens with only Overview and Architecture, and its overview says what the code is and offers the docs it used to have.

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

**Three places** (decision 022), told apart by `placeOf` in `route.ts`:

- **Home** (`HomePage.tsx`, `#/`): one box with the two ways in, both the same card (`StartBox.tsx`, also in the dialog the bars open) that shows what it is working on in place (`Busy.tsx`; `useShaping` in `shaping.ts` shapes an idea here and on the idea page) and only leave it once there is something to show. Only the opening is drawn from the scroll (decision 023): `FormScene` has pages of Markdown come together, fold down to their headings and join into a map (`sheets.ts` holds them and where each lands). `Showcase` then shows a picture of each thing Forma does, standing still, and `CloseScene` has the mark's plates land over the ways in again. `useScrollScene` (`scroll.ts`) gives each scene how far it has been scrolled through, gliding after the scroll, and runs no frames once it has arrived; with reduced motion, nothing flies and the scenes change by a fade. The logo leads here from everywhere (`SiteBar.tsx` holds the logo, the bar and the footer that home and ideas share). Visiting with no address goes to the project if the server was started with one (`given` in `/api/info`), and home otherwise. The pictures in `web/src/shots/` are taken from the app by `pnpm shots` (`web/shots.mjs`, needs Chrome), at the size of a window and of a phone, in light and in dark; run it again after a visible change, then build.
- **An idea** (`#/idea`, above).
- **The project**: the views below, under its name in the bar.

**Built:** seven views share one URL scheme (`#/view?entity=&doc=&line=`):

- **Feature tour** (`featureTour.ts`, in `FeaturesView.tsx`): stops built from the feature workspace and the findings, each naming the part of the page it is about (`data-tour` on the header, requirements, rail groups, tasks and log); the page scrolls that part into view, rings it and dims the rest, with `TourCard` as the caption.
- **Timeline tour** (`timelineTour.ts`, in `TimelineView.tsx`): stops built from `timeline(ix)`, each naming the milestones (`data-tour` is the milestone id) or the log it is about; the same scroll and dimming as the feature tour, without the ring, which the sideways-scrolling roadmap track would clip.
- **Keeping your place** (`place.ts`, `carryPlace` in `model.ts`): on a tab switch `App` asks `placeIn` what to select in the new view: the current entity if that view shows it (features; the architecture graph, which includes features that point into it; scheduled tasks, milestones and progress entries), else the nearest one it shows, two relations out at most, closest ties first (part of, tracks, scheduled in, depends on, ...). The switch runs in a view transition, with the top bar named so it stays put.
- **Search** (`search.ts`): `App` holds a `SearchStep` (a counter and a direction) that Enter, Shift+Enter, the arrows and Cmd/Ctrl+G move; each view passes its ordered match ids to `useMatchCursor`, which opens the next one and reports `{ total, current }` back to the box in `TopBar`. A new list of matches starts again before the first.
- **Doc search** (`docSearch.ts`): the docs view searches titles and paths, then headings, then paragraphs and list items, from the parsed docs already in the scan payload, and opens a doc found inside at its first matching line.
- **Kept commits** (`keptFor` in `server/server.ts`): when another project is opened, a pinned GitHub read goes on a list of the last three instead of being deleted; opening a link to one of those commits (full or short id, same folder) reuses it without a scan.
- **Shared servers** (`isLoopback` in `server/server.ts`): when `--host` is not a loopback address, `/api/open` accepts GitHub links only and `/api/pick-folder` is refused, so a hosted Forma never reads the files of the machine it runs on beyond the project it was started with.
- **Dialogs** (`components/Dialog.tsx`): one shell for starting an idea, opening a project, changing a part and Settings: title, close button, Esc and a click outside.
- **Settings** (`components/Settings.tsx`): the button that ends every bar and its dialog, with three pages: General, Shortcuts (`ShortcutList` from `Shortcuts.tsx`, which "?" opens at) and Your data. `look.ts` holds the theme and less motion: it sets `data-theme` on the page (and `data-festive` with the dark theme for Festive, decision 041, which is the look from December 1 to January 15 when none is chosen, decision 042), which a script in `index.html` does first so nothing flashes, and makes the stylesheet's own reduced-motion rules hold when that is chosen here. `useTheme` is for what CSS can't reach (Mermaid, home's pictures).
- **Shortcuts** (`components/Shortcuts.tsx`): `SHORTCUTS` lists them for a project and for an idea; `App` handles the number keys (in `TAB_VIEWS` order) and ?, `useListKeys` handles j and k in the features and checks lists, and `TopBar` handles /, Cmd/Ctrl+F and Cmd/Ctrl+G. All leave keys alone while typing, with a modifier, or while a dialog is open.
- **Overview** (`OverviewView.tsx`, the default; `#/home` still leads here): what the docs describe in one sentence with the project's own counts, one part of the architecture at a readable size (`layoutFocus`: the most connected part in the middle, what uses it and what it uses on either side, at most five a side, stacked on a phone; clicking a neighbour moves to it; with no architecture, the doc kinds and their counts instead), a picker for the other views with figures for each, questions to try from `/api/questions`. "Take the tour" opens `#/architecture?tour=1`, which starts the tour and drops the flag.
- **Docs:** the doc map.
- **Features:** the feature workspace, with UI component sketches drawn from design-system or spec bullets and themed by design tokens.
- **Architecture:** a dependency graph with impact highlighting.
- **Timeline:** what to do next (`NextSteps.tsx`: alerts to fix, tasks left in the first unfinished milestone, requirements not done yet), then milestones on a rail plus the progress log.
- **Ask:** questions in words, described below.
- **Checks:** verification findings by kind (docs and code disagree, docs disagree with each other, done but the files are missing, docs mention files that are gone, values the code confirms), each doc's findings together. A finding shows the doc's own words, what the code or the other doc says, and links to both lines.

Verification also shows where the work is: each requirement and task in the feature workspace carries its most important finding ("Found in code", "Code disagrees", …), a feature lists its discrepancies under its title, and the "What the docs state" table says whether the code agrees. Evidence in source files opens in a code panel at the line (`/api/file`, which serves only files the scan saw). For GitHub sources the server keeps its clone while it runs and removes it after.

The look (decision 011): neutral surfaces, Figtree with Geist Mono for paths and lines, and one pastel swatch per doc kind and entity type (`SWATCHES` in `kinds.ts`, after Figma's hues). Each swatch is a light and a deep tone; cards, tags and legends draw it as a small two-stop dot, and a feature's header, the home page's panels and its opening (apricot, lilac, sky and rose together) as a soft gradient. Apricot is the accent: the highlighter, the tour's progress and focus rings. Every color is a token at the top of `styles.css`, with its dark value in the block under it (decision 027); a swatch's tint and deep tone are `tintOf` and `deepOf`. Chrome that floats over content is liquid glass (decision 012); the top bar overlays every view, which leaves `--chrome` of room under it.

Every entity link opens the view that suits it (`entityRoute`), and docs offer "Show in …" (`docRoute`). Workflow views are not built yet.

The Architecture view has a guided tour (`tour.ts`, `TourCard.tsx`). Its steps are computed from the architecture graph: an overview, then from components nothing else uses, breadth first along `depends_on` and `decided_by`, one stop per component with the arrows leaving it; then the features and what they use or are designed with; then what is unconnected. Each step names the entities to frame and light, the relations to animate, an optional quote (the entity's first detail or fact) and its citations. The view frames the step's entities beside the tour card, dims everything else, swipes the names with the highlighter and runs a dash pulse along the step's arrows in their direction.

The Architecture view can also show one part up close (`CloseUpView.tsx`, the Map/Up close switch; its model and geometry are in `closeUp.ts`): the part in the middle, what relies on it on the left and what it relies on to the right, one step each way, with an arrow for each relation (`depends_on`, `designed_in`, `decided_by`). It starts from the most connected component. A list of every part, the most connected first, sits beside it and follows the search. Pointing at a neighbour says the connection as a sentence and quotes the doc line it comes from, with a link; picking one makes it the middle, in the address, so Back works and the map shows the same part. Long columns are paged and the card never moves, so nothing needs panning or jumps whatever the size of the project. Where the window is narrow the columns stack and the arrows go. The map itself, when taller than the window, opens where the connected cards at its left edge are closest together (`busiestTop`).

Motion (`Presence.tsx` and the "Coming and going" section of `styles.css`): what opens and closes is wrapped in `Presence`, which keeps it in the page, marked `data-leaving`, until its CSS transitions have run. `@starting-style` is the way in and `data-leaving` the way out of one transition, so turning back halfway works; what is there from the start, or swapped in place, doesn't slide. Docked panels move by their margin, so the page makes room as they come; over a map of more than 300 cards they slide on top instead, and the map is resized once. A tour starts and ends in a view transition (`withTransition(..., "tour")`): the button and the card share the name `tour`, so one grows into the other. `useSettling` lets map cards glide for a moment after the layout changes. One rule switches all of it off for reduced motion.

Outside the tour, selecting or hovering a card shows its impact spreading: each reached card and arrow carries its step from `impact()` as `--step`, and CSS delays its highlight by that many steps. A selected card's lit arrows carry a pulse running against the arrow (`is-spread`), the way a change travels. The Ask view's impact map does the same by column (`--col`): cards fade in column by column and each link draws itself (`pathLength` 1, dash offset) just before the column it reaches.

**Amro** (decision 030) is the Ask agent with a face. `Amro.tsx` is the blob in the bottom-right corner of every project view and the panel that opens out of it; `AmroBlob.tsx` draws the blob in CSS, with its moods (idle, listening, thinking, happy, puzzled) as classes. `amro.ts` keeps the one conversation the panel and the Ask page share, streaming each answer from `POST /api/agent/ask`. `onScreen.ts` works out what is on screen from the route and what views report through `setShown` (the architecture's side and mode). That gives the panel its "Looking at …" line and suggestions, and the `screen` sent with each question. On the server, `src/agent/screen.ts` checks the screen, looks its ids up (code parts and services, entities, docs and files), and turns it into lines for the model's system prompt (`screenBrief`). Without a model, it gives Forma's reader its own explanation of a code part or service. Going to the Ask page flies the corner blob into the page's own (`view-transition-name: amro`). `amro.ts` keeps a project's chats (decision 039): finished answers in local storage, per project, with the chat the tab is in remembered in session storage, so a reload carries on and a new visit starts a new chat (`amroFor`, `newAmroChat`, `openAmroChat`, `useAmroChats`). The Ask page and an idea's Amro tab are both `AmroPage.tsx`: the field, a card of fixed height showing one question and its answer with Back and Next, and the chats under it (`StartList` with an action); an idea's chats are kept with the idea (`shelveChat` in `ideaDraft.ts`). An idea's Amro can offer a feature to add or leave out, a rule for one of the docs, an answer to an open question or a name (decision 040); `src/idea/conventions.ts` recognises the usual rules for a coding agent, which `askIdea` gives itself (`byRules`) when no model can answer. Up and Down in the panel's field go back through what was asked. The face is a few layers that only fade and scale, driven by custom properties each mood or antic sets, so every change of expression is one move on one timing. The panel's suggestions are a row that can be dragged or wheeled sideways (`useDragScroll` in `dragScroll.ts`), with a fade only on the side that has more. `AmroDock` is the corner itself, shared by the project (`Amro`) and an idea's pages (`IdeaAmro.tsx`, which asks with `askIdea` and leaves its suggestions to the idea's Amro tab, `IdeaAsk.tsx`), and the front page (`HomeAmro.tsx`, decision 032, which answers about Forma from `homeAmro.ts` without a model and offers to put an idea or a link in the box). The page calls the model Amro wherever it says who read or wrote something; `AmroName` is that word as a link, and `callAmro()` in `amro.ts` opens whichever dock is on the page.

The Ask view (`AskView.tsx`, `#/ask?q=…`) puts questions to the query layer (component 7) and shows the answer: what the question was read as, the summary, a button to the view that already shows the answer highlighted (a component's impact in Architecture, a feature in Features), and the answer's groups, each item with why it is there and links to its doc and code lines. An impact answer is also drawn as a map (`answerMap.ts`): what changed on the left, what it reaches in columns by steps away, joined by the relations the change spread along, in the apricot highlighter. Long columns are cut with "and N more". The question is asked again after every scan.

### 7. Query layer

- Natural-language questions over the project model ("Which design requirements aren't implemented?").
- Answers come back as a highlighted subgraph or view, with citations to files.

**Agent** (`src/agent/`, decisions 015 and 016): Ask is answered by Forma's own reader, or, when a language model is around, by an agent that looks things up before it answers. Its tools are read-only views of the open scan: search the docs, read a doc or a source file by lines, find files, and the query engine's own answers (about, impact, open work, lists, the checks), each result citing `path:line`. The system prompt carries an overview of the docs and the main parts; the loop runs at most 8 rounds of tool calls, then asks for an answer without tools. The server streams what it does as NDJSON on `POST /api/agent/ask` (`start`, `step` with a label such as "Read docs/spec.md lines 15–30", `answer`, `error`), and the page shows each step as it happens and turns `[path:line]` in the answer into links. Models are reached through the OpenAI-style chat API with plain `fetch` (`provider.ts`): Groq, Google Gemini or OpenRouter with a free key, Ollama on the same computer with none, or any compatible endpoint (`FORMA_LLM_BASE_URL`). The model is picked from the provider's own list by shape (newest general chat model that can call tools), since free-tier model names change; `FORMA_MODEL` overrides. With several keys, `pool.ts` picks one per use (reading: Gemini first; Ask: Groq first) and tries up to four models on each key, passing over one that is used up for the day until its limit should be back. Within one answer (decision 036), a step the provider can't parse is asked again twice at a lower temperature, then handed to a model not yet tried (`pool.pick(use, skip)`), then answered without tools; a per-minute 429 moves to another model first and waits only when there is none (`pool.rest`). Before an answer is sent, `ground.ts` checks it against the evidence (the overview and screen, the questions, the tool results) and leaves out sentences with names, numbers, commits, paths, links, code, citations or rankings nothing read backs; the model is asked once to answer again without them, and the `answer` event says how many were left out (`left`, decision 037). The `history` tool reads `/api/history`'s data: a summary, one person's work, who changed a path, or commits matching words. A model is found, never set up on the page: `GROQ_API_KEY`, `GEMINI_API_KEY` or `OPENROUTER_API_KEY` in the environment, or Ollama running on the same computer; `GET /api/agent` says which. Without one, Forma's own reader answers (`local.ts`), and the page looks the same either way. It sorts the question first: what the project is (the readme's opening, the features and parts), a kind of doc ("what's the spec?" opens the spec and lists what it covers), something the rules read (impact, what's left, lists, answered in brief), a named part (`about`), and "what should I build next" (open work). Then it ranks every section's own text against the question with BM25 over the same stemmed, folded concepts verification uses, headings counting extra, with a few expansions ("how long … last" also looks for expiry, lifetime and timeout), and quotes the one or two best lines of the top sections, each cited. It writes no sentences about the project itself, so it cannot say what the docs do not.

**Built** (`src/query/`): questions in words are read into queries by rules (decision 009), and queries are answered from a scan. Each answer is an `Answer`: a one-line summary, groups of items (each with why it is there and the doc or code lines it comes from) and the entities and relations to highlight. `forma ask` prints answers; the server answers `GET /api/ask?q=` and suggests questions on `GET /api/questions`, from indexes built on the first question after each scan.

- Reading a question (`ask.ts`, `resolve.ts`): first what it names. Paths of docs and source files (or the end of one), then entity names as phrases of the question, ignoring case and endings, longest first. A word that is also a kind of thing ("tasks") only names an entity when capitalized or after "in", "for", "of". Failing a phrase, the entity sharing the most of its name's words with the question, weighted by rarity: one rare word is enough for a feature, component or milestone, two for a requirement or task. Then what it asks, outside the names found: what is affected (impact), what is not built (gaps), entities of a kind or status (list), or else everything about the thing named (about). A question that matches none of these gets suggested questions built from the project's names.

- Impact (`impact.ts`): what is affected if an entity, a doc or a source file changes. A doc changes what it defines; a source file changes the statements verification matched to it. From there the change spreads to what uses the item (`depends_on`, `designed_in`, `decided_by`) and the tasks that track it, and on to their users; to the item's parts and the milestones that plan its tasks; and up to what it is part of, but not back down to its siblings. Something that uses a changed component is affected, its requirements are not. Progress entries and links that mention the item itself are listed too. Each item says why, as a chain ("Uses API server, which uses Database"). The docs that describe what was reached and the code verification tied to it are listed to review.
- Gaps (`gaps.ts`): requirements (or tasks, for a milestone or a feature without requirements) that are not built, in the whole project or within a feature or milestone. Grouped by why: the code disagrees (a contradicted value, a ticked task's missing file), no code matches (verification checked the item's words and found no file; `Verification.unmatched`), partly in the code (least covered first), and not done yet (not ticked off). Items that seem built, and those verification could not check by their words, are counted in the summary.
- Lists and lookups (`describe.ts`): entities of a kind and status, within a feature or milestone (or connected to a component); and everything about an entity (where it is described, its connections, its checks), a doc (what it defines, its discrepancies, links in and out) or a source file (the doc statements matched to it, and the doc lines that name it).

### 8. Write-back (bidirectional sync)

- Edits in a view (rename a node, add a dependency, tick a task, change a status) become **minimal Markdown patches** at the stored source anchors.
- Shown as a diff for approval before writing. Can be committed or opened as a PR.
- Never rewrites whole files or reformats content the user did not touch.

## Tech direction

| Area       | Leaning                                                              |
| ---------- | -------------------------------------------------------------------- |
| Language   | TypeScript end to end                                                |
| Frontend   | React + a graph canvas (React Flow or similar)                       |
| Markdown   | unified / remark                                                     |
| LLM        | Claude via the Anthropic API, with structured outputs for extraction |
| Code index | tree-sitter                                                          |
| Storage    | Local-first. The model is cached as JSON per commit.                 |
| Delivery   | Web app first. CLI (`forma ./repo`) and GitHub App later.            |

The LLM and tree-sitter rows are still plans; the rest is in use (see decisions 003–005). Record real decisions as ADR-style entries in `decisions.md`.
