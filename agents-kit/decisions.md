# Decisions

Lightweight log of architecture and product decisions. Add new entries at the bottom.

Template:

```
## NNN: title
- date: YYYY-MM-DD
- status: proposed | accepted | superseded by NNN
- context: why this came up
- decision: what we chose
- consequences: trade-offs and follow-ups
```

---

## 001: markdown is the source of truth

- date: 2026-12-03
- status: accepted
- context: Tools that bring their own spec format force users to change how they work, which is the main thing Forma avoids.
- decision: Forma reads the user's existing Markdown and only ever writes back to it. Any internal model is a derived cache.
- consequences: Extraction must handle messy, free-form docs. Write-back must make minimal, anchored patches.

## 002: every derived claim must cite a source

- date: 2026-12-03
- status: accepted
- context: LLM-based extraction can hallucinate entities and links.
- decision: Every node, edge and status in the project model carries file + line-range sources. Claims without a citation are dropped.
- consequences: The parser must keep positions through every stage. The UI always shows "where did this come from".

## 003: typescript single package to start

- date: 2026-12-03
- status: accepted
- context: Phase 0 needs a working ingest → parse → dump pipeline quickly. A web UI arrives in phase 1.
- decision: One TypeScript ESM package (Node ≥ 20, pnpm). unified/remark for Markdown, vitest for tests, eslint + prettier for quality, tsx for running in dev. Code lives in `src/` and is split by pipeline stage (`ingest/`, `parse/`, and later `model/`, `views/`).
- consequences: Simple to start with. Split into workspaces (`core`, `web`, `cli`) when the web UI lands.

## 004: pnpm instead of npm

- date: 2026-12-03
- status: accepted
- context: npm kept dropping vitest's platform-specific native binding (`@rolldown/binding-darwin-arm64`) on later installs (npm/cli#4828), which broke the test runner.
- decision: Use pnpm (pinned through `packageManager`). Build scripts must be approved explicitly in `pnpm-workspace.yaml` (`allowBuilds`). Only esbuild is approved so far.
- consequences: Contributors need pnpm. Its workspaces make the later split into `core`/`web`/`cli` packages easy.

## 005: web app lives in `web/` inside the single package

- date: 2026-12-05
- status: accepted
- context: Decision 003 planned to split into `core`/`web`/`cli` workspaces when the web UI arrived. In practice the web app only needs the scanner's types and a few pure helpers, and `forma serve` needs the built app next to the cli.
- decision: Keep one package. The React app lives in `web/` (Vite, React 19, React Flow, dagre, react-markdown) and builds to `dist/web`, which `forma serve` serves. The web code imports types (and pure modules with no node imports) from `src/`. Web-only libraries are devDependencies because they are bundled.
- consequences: One install, one version, one test run. Web code must never import modules that use `node:*`. Revisit the split if `core` gets published on its own.

## 006: rule-based extraction before any LLM

- date: 2026-12-06
- status: accepted
- context: The architecture plans an LLM for classification, entity resolution and relations. Rules already cover the common doc shapes (spec sections and checkboxes, Mermaid diagrams, design-system components, roadmaps, progress logs, ADRs, spec-kit and Kiro folders), and they are fast: about 8 s for a 2,025-doc repo. They are also free, deterministic and testable. Every claim can cite the exact line that produced it.
- decision: The project model is built by rules only. Each entity and relation records the rule that produced it (`evidence`) and a confidence. An LLM may be added later for what rules can't do, always behind source anchors (decision 002).
- consequences: Free-form prose is understood less well. Mention matching on single words is fuzzy, so features below 0.6 confidence are shown as "possible features". Tests against real repos (monicahq/monica) guide the rules.
- later: decision 019 adds a model's reading for docs written any way, behind the same anchors; the rules stay for everything else.

## 007: one feature per spec folder

- date: 2026-12-06
- status: accepted
- context: spec-kit (`specs/085-groups/{spec,plan,tasks,research,…}.md`) and Kiro (`.kiro/specs/<name>/`) write a folder per feature. Read doc by doc, their template headings became features shared by every spec, and task phases became hundreds of global milestones.
- decision: Every doc in such a folder describes one feature. The spec file names it and gives its requirements, tasks and plan files give its tasks (with their phase), and other docs count as describing it. Two folders never merge into one feature.
- consequences: Task phases are not milestones on the timeline. Progress comes from tasks when requirements carry no checkboxes. A loose `specs/foo.md` file is still read section by section.

## 008: verification flags only what it can stand behind

- date: 2026-12-07
- status: accepted
- context: Verification compares amounts stated in docs ("Session expiry: 24 hours", "expire after 7 days") with each other and, next, with the code. A first pass on monicahq/monica flagged 1,034 "conflicts", almost all between different things that happened to share a word ("life event" read as a lifetime, two fields' character limits, test-run durations). An alert list that is mostly wrong gets ignored, and then it is worthless.
- decision: Prefer missing a discrepancy to inventing one.
  - A claim must name what it measures (expiry, timeout, retries, a maximum, …). Its subject is a table row's key, or the words next to the amount in a sentence, not the whole line.
  - Two claims conflict only when they measure the same thing, of the same dimension, on mostly the same subject. Counts must count the same noun.
  - Two sentences need two subject words in common. Rows of one table are never compared with each other, and neither are docs from two different feature folders.
  - A setting named by its key (`SESSION_LIFETIME`) only matches the same key.
  - Against the code, alerts come only from precise checks: a stated amount against a config value, and a file path a doc names. Matching a requirement's words to the code is evidence (verified, partial), never an alert: on monica it called tasks such as "Walk the panel with a screen reader" missing code.
  - Every finding cites both lines.
- consequences: Real conflicts phrased very differently are missed, and so is unbuilt work described only in prose. The medium fixture's session expiry conflict is found, and monica gives no doc-vs-doc findings but real doc-vs-code ones (ticked tasks naming files that were renamed or never written). Each new rule is checked against a real repo before it is kept.

## 009: questions are read by rules, answered from the model

- date: 2026-12-09
- status: accepted
- context: Phase 5 asks questions in words over the project model. An LLM could read any phrasing, but it costs money and a key, needs the network, is slower than typing, and can answer from what it imagines rather than from the docs. The useful questions are few in kind: what a change affects, what is not built, what there is of some kind or status, and what is known about one thing.
- decision: Rules read a question into one of four queries (impact, gaps, list, about), finding what it names among the model's entities, docs and source files. The queries are plain graph walks and lookups over the model and verification, so every answer item cites the doc or code lines it comes from. The answer says what the question was read as. When the rules cannot read a question, the answer says so and suggests questions built from the project's own names, rather than guessing. An LLM may later read questions the rules cannot, into the same queries, so answers still come only from the model.
- consequences: Phrasings the rules do not know are not understood; the suggestions and the "read as" line show what works. Answers are instant, free, offline and testable. Names the model resolves badly (an alias on the wrong entity) are matched badly too.
- later: decision 015 adds an agent for questions the rules cannot read. The rules stay the answer without a model, and its tools.

## 010: motion explains, it does not decorate

- date: 2026-12-10
- status: accepted
- context: Forma's main job is to make a project's architecture clear and easy to follow for someone new to it, and the owner wants the web app to use animation to explain what is going on. Motion helps there, but scattered effects (cards fading in, hover bounces) add noise without saying anything.
- decision: Every animation must say something the still picture does not, and only in answer to what the user did or asked:
  - Where to look: the camera moves to what is being explained, and a highlighter swipe marks it.
  - Which way things connect: a pulse runs along an arrow toward what is used.
  - How a change spreads: what it reaches lights up step by step, in the order it is reached.
  - What changed: new content fades in where it appeared.
    Nothing moves on its own when the page loads. With reduced motion, the camera jumps and nothing else moves; the still state carries the same meaning.
- consequences: Each new view or step decides what its motion explains before adding any. Tours and highlights are computed from the model and tested; the motion itself is CSS on top.

## 011: pastel swatches on quiet surfaces

- date: 2026-12-10
- status: accepted
- context: The owner asked for a lighter, more modern look: a geometric sans like Figtree, pastel two-stop gradients like a paint chip (an apricot from #FFE3CC to #EE7D52), and colors close to Figma's, made more pastel. The first look ("drafting table": graph paper, saturated folder tabs, IBM Plex and a yellow highlighter) gave every card a strong color, so nothing stood out. The app also opened straight onto the doc map, with no sense of what the project is.
- decision:
  - Surfaces, text and lines stay neutral. Color lives in swatches: a pastel pair per doc kind and entity type after Figma's five hues plus a few between them (apricot, coral, lilac, plum, sky, mint, lemon, rose, sea, fog, slate). Text never sits on the deep tone.
  - A swatch is drawn as a small gradient dot next to a label. It is drawn large, as a soft gradient, only where one thing leads a page: a feature's header, the home page's map and view panels, the changed item of an impact map.
  - Apricot is the one accent: the highlighter, selection in the tour and focus rings.
  - Figtree for everything, at 400 to 600, tight tracking only on large headings; Geist Mono for paths, lines and code. Pills for controls and chips, 14 to 16 px corners for cards, 24 to 32 px for panels.
  - A home page comes first: one sentence of what the docs describe, the architecture drawn small, the ways to read it, and questions to try.
  - It refines decision 010 in one place: on the home page the small map draws itself once, column by column, left to right. That is the order the maps are read in, and it is the only motion on load.
- consequences: The kind colors are no longer readable as white text on a tab, so labels sit beside the dot. Doc kinds that share a hue family (spec and guide, plan and decision) rely on the label as well as the color.

## 012: liquid glass, scroll motion and a 3D stack

- date: 2026-12-10
- status: accepted
- context: The owner wants Forma to feel high tech and stay easy for anyone, with much more motion: 3D models that explain, scroll animations and liquid glass. They picture using it on a hackathon project, to explain the architecture to judges and to decide what to do next. Decision 010 allowed motion only in answer to the user, which rules most of that out.
- decision:
  - Explaining stays the first job of motion, and 010's rules still hold inside the maps (camera, highlighter, pulses, spreading).
  - Scrolling counts as asking. Sections rise into place as they scroll in (CSS view timelines, so the motion is tied to the scroll and costs no script), and the home page tells the stack as you scroll: one layer lifts at a time and the layers above it peel away.
  - 3D shows structure, never decoration: the stack is the project's own layers (features, design, components by how deep they are used, decisions), built from the model and tested.
  - Liquid glass only for chrome that floats over content: the top bar, the legend and zoom, the inspector and tour card, the home page's chips and cards. Reading surfaces (doc panel, lists) stay solid enough to read.
  - The home page may move on its own a little: the small map draws once, the hero map tilts toward the pointer, and a soft glow drifts behind the hero.
  - With reduced motion all of it stops; the still page says the same.
- consequences: The bar overlays the content, so every view leaves room under it (`--chrome`) and maps frame below it. Browsers without view timelines show sections without the rise.

## 013: diagrams live in their views, the home page stays short

- date: 2026-12-10
- status: accepted
- context: After trying the 3D stack and a "what to do next" section on the home page, the owner wants the home page short and to the point, with the diagrams and motion in the views where they explain something.
- decision: The home page has the hero (one sentence, the small map, two actions), the ways to read it, and questions to try. The 3D stack is a way of seeing the architecture, so it is the Layers mode of the Architecture view, stepped through with a list, clicks, the arrow keys or the scroll wheel rather than by scrolling the page. What to do next belongs with the plan, in the Timeline view. Every page gets the usual load-in motion (the view fades up, the current tab's pill slides), and 012's other rules stay.
- consequences: The home page no longer scrolls through the stack; 012's line about it is replaced by this.

## 014: open projects from the page

- date: 2026-12-10
- status: accepted
- context: The goal is that anyone can point forma at their project or a GitHub repo and understand it. Starting it with a path on the command line is a step many people will not take, and switching projects meant restarting.
- decision: `forma serve` can start with no project, and the page opens one through `POST /api/open` with a folder or a GitHub URL. The server keeps one project open at a time. Since this endpoint makes the server read any folder or clone any repo it is given, it takes only `application/json` (which a cross-site form or image cannot send), refuses requests whose `Origin` is not the server's own, caps the input at 500 characters, and the server keeps binding to `127.0.0.1` only.
- consequences: The command-line path is optional. The answers still only show what the scan saw, so opening a folder exposes no more than `forma <folder>` would. Pages open on the old project reload when another is opened.

## 015: an agent answers Ask, on a free model of the user's choosing

- date: 2026-12-10
- status: accepted
- context: The rules of decision 009 answer questions about impact, gaps and lists well, but refuse anything else ("what's the spec?", "how does sign-in work?"). People expect to ask in their own words. The owner wants it free to run.
- decision: When a model is connected, an agent answers: a language model with read-only tools over the open scan (search, read docs and code by lines, and the query engine's answers), at most 8 rounds, citing `path:line`. The rule answers stay, shown under the agent's and on their own without a model. Providers are reached through the OpenAI-style chat API, which Groq, Gemini, OpenRouter and Ollama all offer, so there is no SDK and no lock-in; Claude's API has no free tier, so it is not a default. The model is chosen from the provider's own list rather than written down, because free-tier model names change every few months.
- consequences: Questions and the parts of the docs and code the model reads go to the chosen provider, except with Ollama; the connect card says so. Keys are kept in a file only the user can read and never sent to the browser. Docs can contain text written to steer the model; the tools are read-only and limited to what the scan saw, so the worst it can do is answer badly, and every claim cites a line to check. Answers vary with the model; the page names it.

## 016: Forma's own reader answers when there is no model

- date: 2026-12-10
- status: accepted
- context: Decision 015 made Ask an agent on a free model, but that still needs a key or Ollama, and without one the page showed a setup card where an answer should be. Building our own language model is out of reach, and bundling a small one means a download of a gigabyte or more and slow, weak answers on most laptops.
- decision: With no model, a built-in reader answers through the same endpoint and the same events, so the page looks the same. It is retrieval, not generation: it sorts the question by rules, answers what the query engine can, ranks doc sections with BM25 over verification's concepts, and quotes the best lines with citations. A model stays an option, offered as a link under the answer.
- later: the card to connect a model was removed; it read as an upsell. A model is only picked up from the environment or a running Ollama, and the page never asks for one.
- consequences: Every question gets an answer at once, offline and free, and every sentence in it is the docs' own, so it is right about what the docs say even when it misses what was asked. It does not reason across sections or explain in its own words; that is what connecting a model adds. Ranking is tested on the fixtures, and phrasing it does not know falls back to "the docs don't mention that" with names to ask about.

## 017: test fixtures are not the project's docs

- date: 2026-12-10
- status: accepted
- context: Opening forma on itself showed two "discrepancies", both between sample docs in `test/fixtures/medium`, and its features, components and roadmap answers mixed in the sample project's. Most repos with tests keep sample inputs under folders like these, and their docs describe a made-up project on purpose.
- decision: Folders named `fixtures`, `__fixtures__` or `testdata` are skipped by default, like `node_modules`, for both docs and code. The names are matched below the root only, so opening a fixture folder itself still works.
- consequences: Checks and the model describe the project, not its test inputs. A project that keeps real docs in a folder with one of these names loses them; none we have seen does, and the root can be pointed at that folder. Other sample folders (`examples`, `samples`) still count, since they are often real docs; the reader ranks them lower instead.
- amended 2026-12-11: skipping them made docs that name a fixture file look wrong (13 false "files that are gone" on shlokrj/surg-f). Their files are now listed without being read, and a path a doc names counts as there if it is one of them. In the same check, a file the repo's `.gitignore` keeps out (a downloaded video), the destination of a copy or move ("Copy a.json to shared/b.json") and a placeholder name (`CASE.json`) are not called missing.

## 018: reading a repo at a commit, and offering docs its history had

- date: 2026-12-11
- status: accepted; the offer of docs from history was dropped by decision 034
- context: Some people delete their Markdown once a project is built, to keep notes for agents and plans out of the repo. Pasting a commit link from before that read the repo's latest version instead, since `/commit/<sha>` was not understood, and a repo whose docs were removed gave Forma little to show.
- decision: A GitHub link that names a commit reads the repo at that commit, labelled "commit 9da2d20" and never polled, since it cannot change. For a repo on a branch, Forma looks through its recent history (the last 1,000 commits, without file contents) for the newest commit that removed three or more Markdown files at once, and offers to read the commit before it: on the no-docs screen, and on the home page when that commit had at least five docs more than now. Nothing about commits needs to be learned: a commit link just works, and the offer appears by itself.
- consequences: Opening such a repo makes one more clone, of history only, after the page asks; on a slow network that is seconds. The old docs are compared with the code of the same commit, which is what they described. Local folders are not looked at; a commit of a local folder can't be opened from a link. A repo that removed its docs bit by bit, a file or two at a time, is not noticed.

## 019: a language model reads docs written any way

- date: 2026-12-11
- status: accepted
- context: The rules of decision 006 find features, components and milestones only in docs shaped the way they expect: a spec's sections, a "Components" heading, milestone headings, checkboxes. Notes, design write-ups and READMEs written another way showed almost nothing in Features, Architecture and Timeline, or showed their headings ("Background", "How it works") as features. The owner wants Forma to understand any Markdown.
- decision: When a model is connected (the same one Ask uses, decision 015), it reads each doc that rules don't already read exactly, once, and lists the features, components, pieces of UI, milestones and decisions in it, each with the line that names it, what it uses, what it belongs to and one sentence about it. It sees the doc with its lines numbered and code left out; a long doc is shown as an outline. Each item is checked against the doc: an item whose line doesn't name it moves to the nearest line that does, and an item no line names is dropped unless the model points at a heading. The doc's own structure still gives each item its extent, its requirements and tasks and their checkboxes, so progress is never the model's guess. Rules still read what they read exactly: dated log entries, changelogs, Mermaid arrows, spec-kit and Kiro folders, design tokens, templates. The model's word on what kind of doc it is wins unless the front matter or the file name settles it. Readings are cached on disk by the doc's text, the model and the prompt's version. The page shows the rules' map at once; docs are read in the background, three at a time and waiting out rate limits, and the map is built again when they are done (every 30 s during a long read).
- consequences: The model's names and summaries are its words: the sources say "read as a feature by <model>" and a summary is marked "In <model>'s words". Results vary with the model, and a small local model will name things less well than a large one. On free tiers a big repo takes minutes the first time (Gemini allows about 10 requests a minute) and seconds after. Docs go to the provider, as with Ask; `FORMA_READ=off` keeps them home. At most 150 docs are read per project, specs and architecture first. Without a model nothing changes.
- amended 2026-12-11: free tiers count requests, not tokens: Gemini 3.8 Flash allows 5 a minute and 20 a day, which one 29-doc repo used up when each doc was its own request. Docs now go together, as many as the provider's budget allows (`budgetFor`: about 240,000 characters and 40 docs a request for Gemini, much less for Groq and Ollama, whose limits are on tokens or memory), so a project takes one or two requests. An answer that can't be read, usually one cut off, is asked for again in halves. A limit for the day stops the reading at once instead of waiting and trying again, and its message says the requests come back tomorrow, not in a minute.
- amended 2026-12-11: Groq's free tier counts tokens a minute (about 8,000), and the reading's first requests spent a minute's worth just as a question came in. Ask now waits out a per-minute limit, as long as the provider asks (up to 45 s, three times), showing "Waiting 12 s for Groq's per-minute limit" as a step; a day's limit still ends it with a message. The reading waits while a question is being answered, so questions come first, and Groq gets one request at a time of about 3,000 tokens.
- amended 2026-12-11: one key wasn't enough: reading one 28-doc repo spends most of Groq's free tokens for a day, so the next project (or the same one after a redeploy, which loses the cache) stopped after a doc or two, and the page said nothing. Every connected model is now used (`src/agent/pool.ts`): docs are read by Gemini first, which takes a project in one or two requests, and questions are answered by Groq first, which allows many short ones; each takes over from the other when it is used up for the day or its key is refused. What one has read is never read again by another. When reading still stops early the bar says "Only 4 of 28 docs read", with the reason in its tooltip.
- amended 2026-12-11: free limits are counted for each model, not each key, so a key now offers up to four models in order (Gemini: the two newest Flash, then the two newest Flash-Lite; Groq: gpt-oss-120b, then its other general models) and one that is used up, retired or down gives way to the next. `FORMA_MODEL` still pins the first key to one model. Later models in the order read less well; a reading says which one made it.

## 020: one part up close instead of layers

- date: 2026-12-11
- status: accepted
- context: The Layers mode (decisions 012 and 013) showed the project as a 3D stack. After three reworks it still hid what matters: which part uses which. The map shows every connection at once, which stops being readable on a project with many parts.
- decision: The second mode of the Architecture view shows one part with what relies on it and what it relies on, flat, with arrows and the docs' words for each. The stack is removed. The map answers "what is there"; up close answers "what does this touch".
- consequences: It reads the same with 5 parts or 165. It shows one step each way, so a longer chain is followed by picking neighbours or on the map, which marks everything a change reaches.

## 021: Forma also starts from an idea, and hands the writing to the user's agent

- date: 2026-12-12
- status: accepted
- context: Forma only helped once a repo had docs. The owner wants it to be the one place where an idea takes form too: describe a project and get the Markdown files it needs, or a prompt that has an agent make them. A Claude Code plugin or a VS Code extension may follow.
- decision: A page that needs no project takes an idea in the user's own words and returns its form: what it does, its parts and what uses what, the questions left open, and the Markdown files worth writing with what each should cover. The user picks files and answers what they can, and Forma builds one prompt from that. It does not write the docs itself: the user's agent is better placed to, can ask them things, and writes into their repo. The prompt is assembled by code from the form, not written by the model, so it always follows the picks and answers, and it asks for each file in a shape Forma's rules read exactly; a test scans files of those shapes. As with Ask (decisions 015 and 016), a connected model does the shaping and Forma's own rules do it without one, or when none can answer. The core is in `src/idea/` with no web code in it, so a plugin or an extension can use it.
- consequences: With a model the idea's text goes to its provider, and the page says which before anything is sent. The server keeps nothing; the draft stays in the browser. Rules notice only what an idea names outright (accounts, payments, a phone app), so their form is plainer and says it came from rules. Parts are suggestions, and the prompt says so, so the agent can argue with them.

## 022: three places: home, an idea, a project

- date: 2026-12-12
- status: accepted
- context: The first screen disappeared once a project was open. The project's own front page was called Home, with "Start from an idea" and "Open another project" among its buttons, so there was no way back to the start and nowhere that said what Forma does.
- decision: Forma has a home page at `#/` that the logo always leads to. Under it are ideas (`#/idea`) and the open project, whose front page is now its Overview tab. The bar reads as a path: forma / the idea or the project. The project's name still opens the dialog to switch projects. Starting Forma on a folder goes straight to that project; otherwise the first page is home. Old `#/home` links still show the overview.
- consequences: Home has to be kept true as views change, so its pictures come from the app by a command rather than by hand. A hosted Forma has one project open for everyone, so home offers "Back to …" there only to someone who opened that project in the same browser. A project of one's own per visitor would need the server to keep several open.

## 023: one moment told by scrolling, the rest stands still

- date: 2026-12-12
- status: accepted
- context: The first scroll-told home page pinned the window three times: pages becoming a map, six pictures dealt like cards, and the mark assembling. The owner liked the idea but found it too much in places. Render's page, which they pointed to, pins nothing but its bar: sections stand still and only small things in them move.
- decision: Scrolling drives the one thing worth explaining that way, loose pages becoming a map, in fewer turns and less distance. What Forma does is a still grid of pictures that can be skimmed, and the ending is one small landing. Waiting happens where it was started, inside the box, not on a page of its own.
- consequences: The page is about half as long and reads at a glance. A new capability is one more panel, not one more scene.

## 024: an idea is laid out like a project

- date: 2026-12-12
- status: accepted
- context: The idea page was one long column: parts, features, every open question and every file, with the prompt beside it. The owner found it hard to look at and unlike the project's pages, and the two halves of the home page's box looked like two products.
- decision: An idea has tabs in the bar like a project (Overview, Questions, Files), the same header card, rows and dotted map, and its questions come one at a time, stepped through like a tour. The prompt stays beside every tab. Writing an idea and opening a project are one component with one layout, in every state.
- consequences: Each tab fits about one screen. Questions are a click away instead of on the way down, so the overview's main button leads to them and their count is in the tab. A change to the start card or the tabs changes both places at once.

## 025: an idea can be asked about, and suggestions are taken up one by one

- date: 2026-12-12
- status: accepted
- context: Decision 021 keeps the form to what the idea says: anything more is a question. The owner wanted suggestions too, some offered from the start and more on asking.
- decision: An idea has an Ask tab. The form carries up to four suggestions, kept apart from its features, from the model that shaped it or from a fixed list chosen by the idea's signals. A question goes to a model with the idea as it stands and comes back as a short answer and up to four changes: a feature to add, or one to leave out. Nothing changes until the user presses the button beside it, and it then counts as their own edit. With no model, questions are off and say so; rules do not pretend to answer.
- consequences: The form still holds only what the user said or chose, so the prompt does too. Shaping an idea asks for slightly more from the model in the same request; a question is a request of its own. Suggestions change features only: parts follow when the idea is updated or edited by hand.

## 026: a click reads, a double-click opens or changes

- date: 2026-12-12
- status: accepted
- context: Ideas and projects looked alike but answered to different gestures: a double-click zoomed a project's map and did nothing on an idea's. Removing a part meant opening its form, and a change could only be taken back all at once.
- decision: One click picks something and shows what it is, everywhere. A double-click goes further: in a project it opens the card (a feature's page, or the part up close), in an idea it changes the thing clicked, and on empty room in an idea's map it adds a part. Enter on a picked part does the same. Removing a part asks nothing and offers Undo; an idea's changes by hand can be stepped back and forward. The name in the bar opens the list of ideas or projects, and "?" lists the shortcuts of the place you are in.
- consequences: Every gesture also has a button that does the same, since a gesture can't be seen and touch has none. Maps no longer zoom on a double-click; the buttons, the wheel and a pinch do. A selection waits a moment before the map moves, so the second click lands on the same card. Undo lasts as long as the page is open.

## 027: one box to start from, and settings in every bar

- date: 2026-12-12
- status: accepted
- context: Opening a project happened in a box over the page, but a new idea had a screen of its own, and so did changing an idea's words. The bars ended in a "?" that only listed shortcuts, and nothing could be set, dark pages were missing, and what Forma keeps in the browser could only be deleted idea by idea.
- decision: An idea is started, and its words changed, in the same box over the page as a project; home has that box open. Every bar, home's too, ends in Settings: the theme (system, light, dark), less motion and what is connected; the shortcuts; and what is kept here, to copy, bring back or delete. Colors are named in one place (`styles.css`) with a dark value beside each light one, and dark is the same page at night: neutral surfaces, the same swatches as deeper tints, ink buttons turned light.
- consequences: A new color goes in as a token with both values, never in a rule. Home's pictures are taken twice, so there are 24. The theme follows the computer unless one is chosen, so someone with a dark computer sees a dark Forma on their next visit. Reading a project again sits in Settings where the bar has no room for its button.

## 028: read a project from its code, beside its docs

- date: 2026-12-12
- status: accepted
- context: Forma drew only what docs describe, so a repo without docs stopped at "No Markdown files found", and one whose docs name no parts had an empty Architecture view. Tools that explain a repo from its code (GitDiagram, CodeSee, DeepWiki, repo-visualizer, Aider's repo map) show that a map of the code is useful on its own: GitDiagram has a model draw a graph from the file tree and source and then checks every node names a real path; Aider ranks files by what refers to them without any model; repo-visualizer draws the file tree.
- decision: The code is read into a map with no model (`src/code/map.ts`): its files grouped into at most 16 parts by folder (the biggest and shallowest first, small folders folded into their parent, samples and scripts kept whole, config files apart as Setup), imports in nine languages matched to files (TypeScript paths and workspace packages, Python packages, Go modules, Rust crates, Java and PHP by path) as links between parts, outside packages and docker compose images matched to services (Postgres, Redis, Stripe, OpenAI, …, an ORM drawn as its database), and the languages and frameworks it uses. It is not a new page: the Architecture view has a Docs | Code switch, and the code is drawn with the same map, Up close, tour and "if this changes" as the docs, every part opening its key files and every arrow its import line. A project with no docs opens on its overview and architecture read from the code, with the docs it used to have offered from its history; one whose docs name no parts opens Architecture on its code.
- consequences: Any repo opens, docs or not, and a project with both can be compared side by side. Parts are folders, so their names are only as good as the repo's; a model naming and describing parts, limited to the parts that exist, is the next step, as in GitDiagram. Imports read line by line miss what is built at runtime, and a dense repo lights much of its map when one part is picked, since that is how far a change can reach. A project without docs has two tabs, so its number keys are 1 and 2.

## 029: a model names the code's parts, and the docs and code point at each other

- date: 2026-12-12
- status: accepted
- context: Parts read from the code are named after folders ("Lib", "Common"), which says where code is, not what it does. GitDiagram has a model describe a repo and then checks that every node it draws is real. Docs and code drawn as two separate maps also left the reader to work out which part of one is which part of the other.
- decision: Once the docs are read, the same model gets one request for the whole code map (`src/code/describe.ts`): each part's id, folder, files and the names defined in them, and the README's start. It answers with a name of up to four words and one sentence per part, and one sentence for the project. Only answers about ids that exist are kept, a name that is a path or a file or that another part already has is dropped, and the answer is cached on disk by the request and the model. The page shows the model's name with the folder's as another name, its sentence in the model's words, and the project's sentence on a code-only overview. Each part of the architecture names what it is on the other side ("In the code: Ingest, src/ingest"), matched by the starts of their names and by the code paths the docs mention, and one click shows it there. Either map copies as a Mermaid flowchart, linking each box to its folder or doc line on GitHub.
- consequences: With no model connected, or a hosted Forma without keys, parts keep their folder names. A part a model misnames is only renamed, never invented or lost. Matching by name finds most pairs and misses parts the two sides name differently; a doc naming a file of a folder is the stronger signal.

## 030: Amro, the Ask agent, in the corner of every view and aware of the screen

- date: 2026-12-12
- status: accepted
- context: Questions could only be asked on the Ask tab, so asking about the part on screen meant leaving it and naming it. "Explain this" had nothing to point at. Ask also had no face: it was a box, the same in every project.
- decision: The Ask agent is called Amro and has a character: a blob of apricot clay with a face, drawn in CSS. Its shape keeps changing slowly, and it breathes, blinks and looks toward the pointer. While it answers an aura swirls behind it, it beams when an answer lands, and it tilts its head when it couldn't answer. It sits in the bottom-right corner of every project view, and its panel opens out of it at a fixed size. With every question the page sends what is on screen (`web/src/onScreen.ts`): the view, the architecture's side and mode, the picked part, and the open doc or file and line. It sends ids and paths only; the server looks each one up in the project as it read it (`src/agent/screen.ts`). A model is told what is on screen and that "this" means it, and to use everyday words when asked for simple terms. Without a model, Forma's reader explains the part on screen from the code map (its folder, size, what it uses, what uses it, files to start with) or the docs, an open doc at its line, and a project with no docs from its parts. The panel and the Ask tab, now named Amro, share one conversation, and going to the tab flies the blob into the page's own with a view transition. The key A calls it up. Amro is the site's agent, not one page's: an idea's pages have it in the corner too, asking about the idea as it stands, and the idea's Ask tab is Amro's page there. It is drawn matte in the site's apricot, with a plain, slightly lopsided face set low on its body (two dots and a flat mouth), so it sits with the rest of the page rather than shining over it. Now and then, while idle, it does something small at random (a wink, a doze, a spin), for whimsy; never while it answers, and never with less motion.
- consequences: The ids a page sends are only ever looked up, so a page can't put words in Amro's mouth. A question that names something else is answered about that, not the screen. Amro moves more than the rest of Forma, on purpose, and holds still with less motion. Its panel covers the map's corner while open, so the map's zoom buttons sit above the blob.

## 031: every bar ends the same way

- date: 2026-12-12
- status: accepted
- context: A project's bar and an idea's bar had drifted apart. A project's name was cut short and had its counts under it, while an idea's ran the full width with no second line. The idea bar had a "New idea" button that did what its name already did, and a long "Back to owner/repo" button. The project bar had a refresh button and no way back to the idea you came from.
- decision: Every bar is built the same way: the wordmark, then the name, at the same width, with a line under it ("10 docs, 13 connections", "3 features, 6 parts"). Pressing the name opens the list it is in: projects for a project, ideas (with a new one) for an idea. Then come the tabs, and at the end the way back and Settings. The way back is an arrow and a short name, from an idea to the open project and from a project to the idea this tab came from. Reading a project again moved to Settings, where it already was. As the window narrows, both bars give way in the same steps: first the way back shows only its arrow, the names get shorter and the search shows only its magnifier. Then the "forma" word goes, and finally the slash and the way back go too.
- amended: The "other way in" buttons ("New idea" on a project, "Open a project" on an idea) are gone. They looked like nothing else in the bar. Instead, pressing the name opens one dialog, "Ideas and projects", with the front page's two doors ("I have an idea", "I have a project"). It opens on the side you are on, and the other side is one press away. "See all" on the front page and the no-docs page open the same dialog. On the front page, the way back is to the page this tab was last on: the idea, if that is where you came from, and otherwise the open project. The way back gives up its name before anything else in the bar is cut off, and the end of the bar never goes below the arrow and Settings.
- consequences: The bar has no refresh button; Forma already reads the project again when files change, and Settings has the button. "Back to the idea" lasts for the tab, not across visits. A new control in one bar goes in the other too, or has a reason written down not to.

## 032: Amro on the front page answers about Forma, without a model

- date: 2026-12-12
- status: accepted
- context: Amro was in every project and on every idea, but not on the front page, where there is neither. That is where people most need to ask what Forma is and how to start.
- decision: The front page has the same corner blob and panel (`AmroDock`). With no project or idea to look at, it answers about Forma itself from a short list of topics written in the page (`homeAmro.ts`): what Forma is for, opening a project, starting an idea, models, private repos and folders, repos with no docs, the prompt for a coding agent, and Amro itself. It calls no model, so it answers at once and the same way for everyone. Words that are already a GitHub link, or that read like an idea (six words or more, not a question), get the offer to put them in the right side of the box above. Every whole answer, here and in a project or an idea, has a button that copies it.
- consequences: The topics have to be kept true by hand when Forma changes. Anything off the list gets "Here I can tell you how Forma works", rather than a guess.

## 033: private repos, with one workspace per visitor

- date: 2026-12-12
- status: accepted
- context: People want to open private repos, as GitDiagram allows. But a hosted Forma kept one open project for everyone, so whatever one visitor opened, every other visitor saw. That was odd for public repos, and for private ones it would show one person's code to anyone.
- decision: A hosted Forma now keeps one workspace per visitor, named by a random id in an HttpOnly, SameSite=Lax cookie. A workspace holds the open project, its readings, its watcher, the pages listening for changes, and the visitor's GitHub sign-in. Every route uses the requester's own workspace. A server on someone's own computer keeps one workspace, as before. Workspaces end after 45 minutes away, or when there are 40 and a new visitor comes (the one away longest goes); ending one deletes its clones. Visitors sign in in one of two ways. One is a GitHub App, when `FORMA_GITHUB_CLIENT_ID`, `FORMA_GITHUB_CLIENT_SECRET` and `FORMA_GITHUB_APP` are set: read-only, for the repos the visitor picks, and the OAuth state is checked and spent on any answer. The other is a pasted token, checked with GitHub's `/user`. The token stays in the server's memory, in that workspace. It reaches git only through its environment, as an Authorization header for github.com (`gitEnv`), never on the command line, in a URL or in the clone's config. The page only ever learns who is signed in. A repo read with a token is marked private when GitHub says so, and the bar shows a lock. Signing out revokes an app token, and closes a private project, which sends the page home.
- consequences: Visitors to a hosted Forma no longer see each other's projects, public or private. A server restart signs everyone out and closes their projects. Each workspace holds its own clone, so memory and disk grow with visitors, up to the cap. With a model connected, a private repo's docs and questions are sent to it like any other repo's; the sign-in box says so. The GitHub App has to be made by whoever runs the site, and the README says how.

## 034: no search for docs a repo used to have, and a signed-in visitor's repos listed

- date: 2026-12-13
- status: accepted
- context: Decision 018's search through history for a commit that deleted many docs at once worked on the repo it was made for, but on other repos it rarely found anything: docs are usually removed a few at a time, or never written. It cost a second clone and a note on the home page that seldom appeared. Separately, once signed in to GitHub, the only sign of it was a button with the login; people still had to find and paste each private repo's link.
- decision: The search is gone (`/api/earlier-docs`, `src/ingest/history.ts` and the notes on the no-docs screen and the home page). A commit link still reads the repo at that commit. Signed in, `/api/github/repos` lists what the sign-in can read: through the app, the repos of each installation the visitor can see; with a token, `/user/repos`, newest push first, at most 300, remembered for a minute in the workspace and forgotten on sign-out. The project box lists them in place of recent projects: the ones opened lately first, then the rest by last change, with a lock on private ones. (Since changed: "Your repositories" lists only these, by last change, and what was opened stays in "Recent", which says when; see progress for 2026-12-13.) Typing narrows the list, and Enter opens the first match. Coming back to the tab after 20 seconds asks GitHub again, so repos just given to the app appear.
- consequences: Repos without docs just say so; to see old docs, paste a commit link. A visitor with many repos sees only the 300 changed most recently; a link still opens any other. The list costs one or more GitHub requests per sign-in and per return to the tab, well inside GitHub's per-user limits.

## 035: who made what, and earlier versions, from a repo's history

- date: 2026-12-13
- status: accepted
- context: In group projects (class projects especially) people want to see who did what: who to ask about a part, and who built a feature. Separately, decision 034 dropped the guess at which old commit had docs; the owner asked instead for a way to choose any commit to read the repo at.
- decision: `/api/history` reads the open project's last 500 commits, once per version of it, when the page first asks. A GitHub repo's history is fetched into its own bare folder with commits and trees but no file contents (`--filter=blob:none --depth=500`). A local folder's comes from its own `.git`. Paths are relative to the folder read. Each commit's author becomes a person. One person's commits are joined when they share a GitHub username (from a no-reply address, or from GitHub's commit list for the newest 100), an email, or a name. Bots are kept apart. Files the shallow clone's oldest commit seems to add are not credited to it. People appear only in a group project: at least two who aren't bots, each with 2 commits or 5% of them, whichever is more. The overview then has "Who made it": each person's commits, share, last commit, and the parts and docs they changed most, as links. A part's details and a feature's rail say who worked on it, by share of the changes to its files. For a feature, those are its docs and the code that matches it and its components, and the panel says so. "Earlier versions", under the overview's intro, lists the commits to find by message, author or id, and opens one as a commit link does; a commit not listed opens from its id; from an old commit, "Back to the latest" returns.
- consequences: Shares count changes to files, not lines, so a rename or a formatting pass weighs as much as real work. They say who touched what, not who wrote what is there now. A history longer than 500 commits only counts the last 500. A name without a GitHub username shows initials, not a picture, and pictures come from github.com. Opening a version is a full read, as opening the repo is: on a big repo it takes as long.

## 036: Amro keeps going when a model fumbles, and reads the history

- date: 2026-12-13
- status: accepted
- context: Asked "what did mihir do", Amro on Groq failed with a 400 ("Parsing failed", `failed_generation`): the model had written a tool call Groq could not parse. Amro then waited out per-minute limits and gave up with the docs' own words. Nothing in its tools could answer a question about people anyway.
- decision: A 400 that says the model's own step could not be parsed is marked as bad output (`ModelError.badOutput`). Amro asks the same model again, up to twice, at a lower temperature; then switches to another model from the pool that hasn't been tried in this answer; and with none left, answers without tools from what it has read so far. A per-minute 429 switches to another model at once the first time, and waits only when there is none (the pool rests that model for its retry-after). A new read-only tool, `history`, answers from decision 035's history: a summary of who made the project, one person's commits and the files they changed most, who changed a path, or commits whose message matches words. The system prompt says to use it for questions about people and to cite commits as `[commit 1a2b3c4]`. Tool results are cut at 5,000 characters, to stay under free tiers' per-minute token limits.
- consequences: A fumbled step costs at most two quick retries before another model takes over. An answer may come from a different model than it started with, and the step labels say why. With only one key, a per-minute limit still means a wait. The history tool reads the same 500 commits the overview does, so it can't speak to older work.

## 037: an answer says only what Amro read

- date: 2026-12-13
- status: accepted
- context: Amro called the owner "Shlok Rajan" (a surname read into the username "shlokrj"), listed a contributor first as if they had done most, and cited "[history: …]", which links nowhere. The owner would rather Amro say nothing than say something wrong.
- decision: Every answer from a model is checked against its evidence before it is sent (`src/agent/ground.ts`). The evidence is the system prompt's overview and screen, the questions, and every tool result, but not earlier answers. A sentence or list item is left out when it has a citation to a line no result showed, or to one that shares no word with it; a commit id, link, @username or file path nothing named and the project doesn't have; a number that appears nowhere in the evidence; a capitalised name the evidence never uses (a sentence's first word counts only when it is plainly a name); code that wasn't read; or "the most active" for someone history doesn't rank there. Labels written like citations are taken out. If anything was left out, the model is told which sentences and asked once to answer again; that answer is checked the same way and sent. If nothing is left, Amro says it couldn't find a sure answer. The page says how many things were left out. The system prompt lists the usual assumptions to avoid: surnames and roles, characterising work, rounding and adding up, a stack projects usually have, planned taken for built, and repeating an earlier answer.
- consequences: Wrong specifics (names, numbers, ids, paths, products, rankings, line numbers) don't reach the page. A wrong claim in plain words with nothing specific in it can still pass, since the check can't tell it from a paraphrase. A true sentence with a number the model worked out, or a product it knows but the project never names, is left out too. A question that needs one more pass costs one more request.

## 038: a GitHub sign-in kept, sealed, in the visitor's browser

- date: 2026-12-13
- status: accepted
- context: Decision 033 kept a sign-in only in the server's memory, in the visitor's workspace. A workspace ends after 45 minutes away, and all of them end when the server restarts, which a free host does after a quarter of an hour asleep. The page went on showing the login, then "GitHub didn't list your repositories", and a private repo in the list failed to open with "It may be private, or spelled differently".
- decision: On a hosted Forma the sign-in (token, login, how it was made, and an app token's renewal and expiry) is also kept in an HttpOnly, SameSite=Lax cookie, Secure over https, for 30 days, sealed with AES-256-GCM (`src/server/keep.ts`). The key comes from `FORMA_SECRET`, else the GitHub App's client secret, else one made at start (which keeps it only until a restart). Each request to a workspace without a sign-in restores it from the cookie, renews an app token that is due, and writes the cookie again only when the sign-in changed; signing out, or a renewal GitHub refuses, deletes it. The page still never sees the token. When listing repos fails, the page asks whether it is still signed in, and if it isn't, the box says the sign-in ended instead of keeping the name. Opening a repo GitHub won't show says why for this visitor (`cantRead`): signed out, sign in; signed in and listed, sign in again; signed in through the app and not listed, choose it in "Choose repositories"; a token, check its access; on one's own computer, check git there.
- consequences: Restarts and time away no longer sign people out. The token now also lives in the visitor's browser, sealed: someone with the cookie and the server's secret could read it, so the secret matters more than before, and changing it signs everyone out. A sign-in revoked on GitHub is noticed at the next request that uses it. The open project still goes with the workspace.

## 039: Amro is one page, with a new chat each visit

- date: 2026-12-13
- status: accepted
- context: Amro worked differently in each place. On an idea, a question moved into its own card with Back and Next; on a project, it stayed in the field and the answer came below. Earlier questions could be reached only one at a time. An idea's Amro also misread "make sure the agents.md makes the agents know to not cocommit" as being about data written at once, and could only suggest features. On a project, a model switch started the next model from nothing, and a README that opens with an HTML `<p align="center">` line was quoted as its summary.
- decision: Both pages are `AmroPage.tsx`: a heading with Amro's face, the field, a note on what Amro reads, a few questions to start, then a card of fixed height with the question shown as its title, the answer under it, and "Question N of M" with Back and Next. Under it is "Chats", with "New chat". Each visit starts a new chat: a project's chats are kept per project in local storage (12) and the tab remembers which one it is in, so a reload carries on; an idea's are kept with the idea (8), and the first time a tab opens an idea, the last chat is put with the earlier ones. Opening an earlier chat carries it on. An idea's Amro is told to work out what was meant first (typos, "cocommit" as co-authored commits, questions about how the agent works being about AGENTS.md) and to say which reading it took. It can suggest a rule ("do": "rule") for one of the docs the prompt asks for (else AGENTS.md); a rule taken up goes in the prompt under "Write these down too". It is sent the docs the prompt asks for and the rules taken up. On a project, when one model gives way to another, what the first one's tools found is given to the next as a note, and grounding counts it as evidence. A doc's title can come from an HTML `<h1>`, and summaries skip lines that are HTML.
- consequences: The two pages look and move the same, and what was asked is a list to go back to rather than a row of Back presses. A question asked from a link before the project's chats are loaded is kept in the chat they open. Chats live in this browser only. A rule is the model's wording, which the agent writing the docs rewrites in its own.

## 040: an idea's Amro acts on what you tell it, and knows the usual agent rules

- date: 2026-12-13
- status: accepted
- context: Much of what people type to an idea's Amro is not a question but something they are telling it: who it is for, a name, a technology, or how their coding agent should work ("never push", "use pnpm", "don't cocommit"). Amro could only answer and suggest features, misread agent rules as product questions, and said nothing at all when every model was busy.
- decision: The ask prompt sorts what was said by where it belongs: how the agent works goes in AGENTS.md; a choice of technology, how it should look, or a decision goes in architecture, spec or decisions when that doc is asked for; something that settles an open question is offered as its answer; a name is offered as the name; something to do is a feature. Two kinds of suggestion are added: "answer" (one of the open questions, as listed, which "Use" settles) and "name" (which "Use" makes the project's name). The model is sent the open questions. `src/idea/conventions.ts` recognises the common agent rules from plain wording (co-authors, conventional commits, a commit per feature, never push, history, branches, tests, linting, dependencies, secrets, risky commands, keeping docs, package manager, strict types, emoji, asking when unsure, only what was asked), each with its wording for AGENTS.md. Where a word also has a product meaning (push notifications, co-authoring a list, a shop's branch, confirming a delete) the rule needs git or the agent named too. What it recognises is shown to the model, kept when the model offers no rule of its own, and, when no model can answer, given as Forma's own answer, said to be so. Anything else still needs a model.
- consequences: Telling Amro something changes the prompt in one click, and the usual agent rules come out the same each time, with or without a model. A rule phrased in a way the patterns don't know still depends on the model. The patterns are kept narrow, so some real requests are missed rather than product requests read as rules.

## 041: a festive theme

- date: 2026-12-14
- status: accepted
- context: A theme for the holidays was asked for, as a bit of fun. It must not break anything the dark theme already gets right, or need every rule written again.
- decision: "Festive" is a fourth choice in Settings, beside System, Light and Dark. `look.ts` (and `index.html`, before anything is drawn) puts `data-theme="dark"` on the page with `data-festive`, so every dark rule holds and `:root[data-festive]` changes only colors the light page already has: pine for the paper and surfaces, cranberry for the accent, gold and pine in the front page's field and the maps' wash. The kinds keep their swatches, so a feature is still apricot. Snow falls on the front page in two layers of flakes; each layer reaches one tile above the page and falls exactly one tile by transform, with a separate sway out and back, so the loop has no seam and keeps moving while the page is busy, and rests on the top of each floating page; a string of lights in cranberry, pine, ice and warm white hangs across the top and twinkles out of step. Both stop with less motion. There is no gold or yellow in the field. Amro wears a hat drawn in its own clay (an SVG lit from the top left like its body, with a puffy brim and a pom-pom, no outlines), which moves with it but not with its face. It is offered all year.
- consequences: One block of colors and two small effects; the rest is the dark theme. A color added to the dark theme later is festive too unless festive sets its own.

## 042: festive by default in the holidays

- date: 2026-12-16
- status: accepted
- context: Festive was asked to be what people see for the holidays, from the start of December to the middle of January, without taking away anyone's choice.
- decision: From December 1 to January 15, by the visitor's own clock, the look is Festive when nothing has been chosen in Settings. `lookOf` in `look.ts` decides it, and `index.html` has the same dates so the page is festive before it is drawn. A choice is now kept whatever it is, System included, so someone who picks System or Light keeps it through the season. Outside those dates nothing changes.
- consequences: Someone who chose System before this change had nothing stored, so they see Festive this season until they choose again. The dates live in two places that must agree.

## 043: liquid glass that bends the page

- date: 2026-12-24
- status: superseded by 044
- context: The floating chrome (the bars, legends, map controls, switches, the tour and the front page's box) was frosted glass: a blur, a fill and a white rim. It was asked to feel more like liquid glass, as in a reference whose panes refract what moves behind them.
- decision: `glass.ts` draws, for each floating pane, a displacement map of its own size and corners: flat in the middle, and toward the rim a squircle dome that turns the light inward by Snell's law at n = 1.5, red a little more than blue. An SVG filter uses it in the pane's `backdrop-filter`, so the page shows through clear in the middle and bends at the edge. Panes of one size share a filter, and filters no pane uses are dropped. Only Chromium bends a backdrop through an SVG filter, so the module runs only there (`navigator.userAgentData` names Chromium) and marks the page `data-lens`; elsewhere the frosted glass stays. With the lens the blur drops to 1px and the fill is lighter; panes that hold paragraphs keep a 10px blur to read over anything. Every pane's rim is now a hairline of light on two sides, brighter at the top left, with a soft glow inside it, in light and dark. Less transparency, when asked for by the computer, makes the fill nearly solid.
- consequences: The glass looks different in Chromium and in Safari or Firefox, though both are glass and nothing moves or changes size. A pane whose corners change without its size changing keeps its old map until it is resized.

## 044: liquid glass drawn in light, not bent

- date: 2026-12-24
- status: accepted
- context: The bending glass of 043 lagged: the browser filters a backdrop through an SVG filter without the graphics card, again on every frame the page moves under a pane, and stalled when the map first moved. With so little frosting, the map's own text behind the bar and the legend fought with theirs. Moving between views, the bar flashed clear and frosted again, because the view transition draws the held bar apart from the page, with nothing behind it to filter.
- decision: `glass.ts` is gone. A floating pane blurs what is behind it enough that it is soft color, never letters (12px, more saturated and a little brighter, as light is through glass), under a lighter fill than before, and the glass is in the light on it: a hairline rim on two sides, brighter at the top left, a gloss along the top, a bevel inside the edge and a soft shadow where it sits, in light and dark. Panes that hold paragraphs or lists (the tour, the inspector, the close-up's parts, the next steps) are frosted further. All of it is drawn by the graphics card. While a view transition holds the bar, the same backdrop is put on its group, so it looks the same throughout. Less transparency, when asked for by the computer, makes the fill nearly solid.
- consequences: The glass does not refract at the rim; it reads as glass by its light and its edge. It looks the same in every browser.

## 045: one MCP server links an idea to every coding agent

- date: 2026-12-24
- status: accepted
- context: An idea reaches the user's agent by copy and paste, once (decision 021). The owner wants people to hook Forma straight into their agents, such as Claude Code, Codex and VS Code, by an extension or a plugin. Each agent has its own way to be extended, but all of them take MCP servers.
- decision: Forma ships one MCP server, `forma mcp`, built on `src/idea/`, the scan and the code reader, so its answers match the web app's. Each agent gets a thin wrapper around it: a Claude Code plugin (the server and skills), the config lines for Codex, Cursor and others, and a VS Code extension that registers the server and adds what only an editor can (a panel, the status bar, the Problems list). The idea reaches the folder as `.forma/idea.json`, written by Forma on the user's own computer, or carried in a link's fragment from the hosted site, which still keeps nothing. With Forma running locally, the idea page follows the folder while the agent writes. The prompt is still built by code, and the server writes only inside `.forma/`.
- consequences: One server to test and keep right, instead of one integration per agent. The live view needs Forma on the user's own computer; the hosted site can hand an idea off but can't watch a folder. Setup lines need a package name Forma owns, since `forma` on npm is someone else's: it is `giveitforma`, with `forma` kept as the command. Planned in `agents-kit/idea/`.

## 046: the wrappers only ask the server, and what Forma matches it matches by words

- date: 2026-12-25
- status: accepted
- context: Building phase 9 (decision 045) raised the same two questions in several places: whether the Claude Code plugin and the VS Code extension should read the folder themselves, and how the idea page should tell whether a doc "has" one of the idea's parts or features.
- decision: The plugin and the extension read nothing themselves: they start `forma mcp` and ask it, the extension through a small MCP client of its own, so the editor, the agent and the page read the folder the same way. An idea's part or feature is in the docs when the docs name it with the same words, or all of one's words are in the other ("Server" and "API server"); never by meaning, so "Database" written up as "Postgres" shows as not there. The vague words asked about, and the order `next_step` works in (the docs asked for, then disagreements with the code, then the roadmap's next milestone, then open requirements), are fixed rules.
- consequences: A wrapper can't drift from the server, and every one is tested by driving the real server. Some parts the agent names differently show as missing until the idea or the doc is changed to match, which is a nudge to use one name everywhere, as the prompt already asks. A model could match by meaning later, saying so, as it reads docs now (decision 019).

## 047: an idea and a project share one overview and one type scale

- date: 2026-12-25
- status: accepted
- context: An idea's overview and a project's were built apart. The idea's was a colored card holding its name, small figures and smaller buttons, with section titles in small bold type and its map on dotted paper; the project's opened on the page with a display headline, large buttons and its map in a colored field, with quiet grey section labels. View titles mostly shared one size, but not everywhere.
- decision: Both overviews open the same way: the name as a display headline, a lede, figures, large buttons and a quiet line on how it was read, open on the page, with the map below or beside it as the one thing in color. Every page uses one scale: an overview's headline, a view's title at 28px, a section's title at 20px, and figures in one style (32px in an overview's hero, 24px in a card's head). Detail pages, such as a feature, keep their colored card head.
- consequences: Moving between an idea and a project no longer feels like two products. A new view takes its sizes from the scale instead of picking its own.
