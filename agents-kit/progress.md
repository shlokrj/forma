# Progress

Running log of what has been done. Newest entries at the top. Tick items off in [roadmap.md](roadmap.md) as they are finished.

## Current phase

**Phase 6: explain the project**: every item is done (the architecture tour, changes that spread step by step, the home page, layers, what to do next, opening projects from the app, tours of a feature and of the timeline, and views that keep your place). Its exit, someone new explaining the architecture after the tour, is still to be tried with a person. Phases 0–5 are done. Next: phase 7, bidirectional sync.

## Log

### 2026-12-11

- Reading the docs with Gemini takes one or two requests a project instead of one a doc: Gemini's free tier allows 20 requests a day, and one 29-doc repo had used them all. Docs go together up to each provider's budget, an answer cut off is asked for again in halves, and a day's limit stops the reading at once with a message that says the requests come back tomorrow, instead of "try again in a minute".
- An architecture with one part on it offers no tour and no layers, which had nothing to show; Ask's starter "How does … work?" names the feature Forma is surest of, not the first section it found ("How does Jobs work?").
- On a phone, Checks keeps code names whole ("ToolReport", not "ToolRepor / t") and puts the file under them, and the legends of both maps stop short of the zoom buttons instead of running under them.
- Two false discrepancies are gone (found on Kgan3039/ai-market-sentiment-dashboard). A number with no unit is compared with a stated time only if its name holds one ("ten minutes" had been held against `test_size = 0.2`). Two records of different days ("observation-2026-08-23.md", "observation-2026-10-14.md") are not compared with each other, since each says what it saw then.
- Notes about the project ("Reading the docs: 4 of 30", "Updated") hang in a small pill under the bar's right end instead of sitting in its row: the bar no longer squeezes the search box and the project's name each time a note comes or goes, and phones show the notes too.
- A language model reads docs written any way (decision 019). With the model Ask uses, Forma reads each doc the rules don't read exactly and finds its features, components, screens, milestones and decisions, with what uses what. Each one must point at a line that names it, or it is dropped, and checkboxes, progress, log entries and diagrams are still read from the doc itself. The map shows at once from the rules; the top bar says "Reading the docs: 12 of 40" while the model reads in the background, and the map is built again when it is done. Readings are cached by doc text, so only changed docs are read again. A feature shows the model's one-line summary, marked as its words, and the home page says which model read the docs. `FORMA_READ=off` turns it off.
- Arriving in a project from the first screen has its own timing: the reading screen steps back and blurs away while the logo flies to the bar, and the project fades in a beat later, its parts rising as usual. Before, the two screens crossfaded in 180 ms, faster than the logo's flight.
- While a project is read, the seconds counter fades in below the text without moving it: on the first screen the text had jumped up when the counter appeared.
- The hosted open dialog speaks only of GitHub links; the line about running Forma on your own computer to open a folder is gone, as more confusing than helpful there.
- An answer listing what is in a milestone or feature no longer repeats it on every line: "What's planned in Phase 7?" lists "Not done." under each task, not "Not done. Planned in Phase 7: bidirectional sync."
- On a phone the question box hints "Ask a question" instead of an example cut off mid-word.
- A page with nothing to show starts below the floating bar on a phone, where the bar is two rows tall; its heading had been tucked under the bar.
- On a phone the roadmap opens at the current phase itself (two phases do not fit side by side), and its doc path sits whole under the title instead of breaking mid-word.
- On a phone the row of tabs scrolls to keep the current view's tab in sight.
- On a phone the bar is back to one row of mark, search and buttons over a row of tabs: the rules that keep the wide bar from overflowing had also reached the phone layout, pushing the reload button onto a row of its own and the bar over the page.
- With discrepancies to show, Checks lists "Matched to code" last among its groups, in place of a note pointing elsewhere.
- Checks with nothing to look at is one page, not an empty list beside an empty page: it says nothing disagrees and lists below it, by doc, the requirements and tasks matched to code, each with the files whose names share its words and a note that a match by words is a hint. Before, it pointed at "the feature workspace", a name the app does not use, where on many projects those tasks do not appear at all.
- A folder unpacked from a GitHub download ("surg-f-9da2d20f…") goes by the repo's name, "surg-f", and a long name with no spaces breaks in the home headline instead of running under the map.
- Features no longer says "No features match." above a list of possible features when nothing was searched; with a search that finds nothing it names the search. The sentence naming a feature's docs ends with a period before what follows.
- The bar fits every width above a phone. Below 1280 px "Open project" folds to its folder icon (named on hover); below 1100 px the bar tightens and shows the mark without the word; below 960 px the project name leaves it. The buttons never shrink: at 1280 px with a long name the reload button had been squeezed to half its width.
- Features with none found offers the timeline when the docs have a roadmap, instead of ending at how to write a spec.
- The search box's hints fit the box: "Find a component", "Find a task or note", "Find a check" instead of hints cut off mid-word.
- A long roadmap opens scrolled to where the work is: the first phase not done, with the last done one beside it. On Forma's own roadmap Phase 7 was off the right edge.
- An architecture map too wide to read whole opens at its left edge, where the arrows begin, instead of a middle cut off on both sides.
- A numbered milestone answers to its number alone: "What's planned in Phase 7?" finds "Phase 7: bidirectional sync", as "v0.2" finds "v0.2: beta". The suggested question names the next milestone not yet done by that short label, so the home view asks "What's planned in Phase 7?" instead of "What's planned in Phase 6: explain the project?", a phase already finished.
- The first screen and the foot of the home view say who made Forma ("Made by Shlok", linking shlok.fyi) beside a GitHub mark that links the repo. On the home view it sits in the middle of the foot, as it does on the first screen.
- The first screen shows one logo from start to finish. When you open a project, the headline fades up and away and the logo glides down to sit above "Downloading and reading", its plates lifting while Forma reads; once read, the logo flies into the bar. Before, a second logo appeared under the first.
- A hosted Forma (the Render site) no longer offers "Choose a folder", which could only ever look at the server's own disk: the open dialog asks for a GitHub link, with the cursor in it, and says that opening a folder needs Forma on your own computer. The page learns this from `GET /api/info`.
- Forma can be hosted: `serve --host 0.0.0.0` listens for other machines and the port defaults to `$PORT`, so it runs on Render and similar services (README, "Hosting it"). Reachable from other machines, it opens GitHub links only: opening a folder would show the server's own files to anyone.
- A spec's "Workflow", "Shared contracts", "Interfaces", "Data flow" and "Conventions" sections are no longer read as features. On surg-f the features were "Workflow" and "Shared contracts"; now only "Stage 3: video localization" is left.
- A plan's section that is only named like a milestone ("Stage 3: video localization" in a contract proposal, with prose under it) is no longer drawn as the roadmap; a plan's milestones need work listed under them. Roadmap docs keep the looser rule.
- Each tab says what it is for on hover ("Where the docs and the code disagree", "What to do next, the roadmap and the progress log"), with its number key.
- No more false "files that are gone". On shlokrj/surg-f at 9da2d20, all 13 were wrong and none are left: files in test fixture folders are listed (not read) so docs that name them check out, files the repo's `.gitignore` keeps out on purpose don't count, nor does where a copy or move is going ("Copy a.json to shared/b.json"), nor a placeholder like `CASE.json` (decision 017, amended).
- A repo read at a commit is kept after another project is opened (the last three), since a commit never changes: going back to it is instant instead of downloading it again. On surg-f at 9da2d20, reopening took 0.01 s instead of 59 s. Kept clones are removed when Forma stops.
- Opening a GitHub link names it properly ("shlokrj/surg-f at commit 9da2d20", not "commit/9da2d20f260b…"), in the wait and in the recent projects, and the wait counts the seconds from 3 s on; past 15 s it says it is still downloading from GitHub and that the time depends on the connection, so a slow clone doesn't look stuck.
- The doc and code panels can be made wider or narrower by dragging their left edge (or focusing it and using the arrow keys); double-click puts the width back, and Forma remembers it. Clicking a doc's or file's path copies it and says "Copied".
- A doc opened while searching has the words marked wherever they appear, as find in a browser marks them (the CSS Custom Highlight API, so the doc's markup is untouched). "Open in VS Code" and "View on GitHub" in the doc panel open at the line the doc was opened at.
- On a phone: the doc map opens on the README at a readable size from a dozen docs up (it was sixty, so a 35-doc repo opened as specks), the doc kinds scroll sideways in one row instead of covering a third of the map, and the search box says "Search" rather than a cut-off "Find a feat".
- Docs search looks inside the docs: a doc named for the words comes first, then docs with them in a heading, then docs with them in the text, and a doc found inside opens at that line, highlighted. On surg-f, "gallbladder" finds 24 docs; before, it found none.
- Keyboard shortcuts: 1 to 6 switch views in tab order (keeping your place), j and k step through the features or checks list, and ? lists every key. Tabs show their number on hover.
- A pass over every view: "What to do next" folds empty columns into one line ("Nothing is left on the roadmap. No requirements are left open.") instead of cards that say "Nothing here"; checks no longer repeat each line's own path in its message; a feature with no tasks shows 0 like the other counts, not "None"; Ask suggests questions about names short enough to read; the timeline brings a selection made elsewhere to the middle of the screen rather than its bottom edge.
- Search steps through what it finds, as find in a browser does: Enter opens the next match and Shift+Enter the one before, going round at either end, and the box says "2 of 3" with arrows to step by mouse. It works the same in every view: docs, features, architecture, the timeline and checks (a group at a time). `/` or Cmd/Ctrl+F puts the cursor in the box (a second Cmd+F is the browser's own), Cmd/Ctrl+G and Shift+Cmd/Ctrl+G step from anywhere, and Escape clears the search, then leaves the box. Before, Enter only ever opened the first match. The project name has more room before the tabs, and the search box gives way first when the bar is short of space.
- A repo read at a commit says so under its name in the top bar ("commit 9da2d20, 35 docs"), not only in a tooltip, so it is clear the docs are from then and not the latest.
- Switching views keeps your place. The tab you go to opens on what you had selected if it shows it, else on the nearest thing it does: a feature stays picked in Architecture, with what it uses; on the timeline it is the roadmap task that tracks it; a component in Features opens the feature that relies on it; a milestone in Features, a feature its tasks track. The page crossfades in 180 ms while the bar holds still, and not at all with reduced motion.
- A help page's "Next steps" list is no longer read as a roadmap milestone. On monicahq/monica, a page called "the timeline" had made one, and "Build next" listed its links as raw `@doc(life-events.record, …)` directives. A roadmap's "Next" heading, as in Now / Next / Later, still counts, and so does a "Next steps" section with checkboxes.
- A tour of the timeline: "Walk me through it" by the roadmap goes through where the plan stands (milestones, tasks ticked, the latest log entry), what is done, the milestone being worked on and what is left in it, what comes after, and the newest progress entry, quoted. Each stop dims the rest of the timeline and cites the roadmap lines. Long task names are cut to their first clause, so "Left: Tours of a feature and Transitions between views that keep your place" stays readable.
- A tour of each feature: "Walk me through it" on a feature's page goes through what it is, what it has to do, where the code builds it (the files the checks matched each requirement to), where the docs and the code disagree, what it looks like, what it relies on, where it is on the plan and the latest progress. Each stop scrolls its part of the page into view and rings it, dims the rest, cites the lines it comes from, and leaves out what the docs don't say. The caption moves left when the stop is in the right-hand rail. Arrow keys and Escape work as in the architecture tour.
- Step numbers drawn into names ("② Unity Catalog volume") are dropped, from diagram labels and headings alike.
- A GitHub commit link (`/commit/<sha>`, a short id too) reads the repo as it was at that commit, labelled "commit 9da2d20" and never polled (decision 018). Before, it read the latest version. When a repo's docs were removed, Forma finds the commit that removed them and offers the one before: the no-docs screen says what removed them and opens it, and the home page mentions it when the earlier version had at least five docs more. On shlokrj/surg-f, it found 35 docs at 9da2d20 before "chore: remove internal notes", in about 5 seconds. The home heading uses the repo's name without its owner and doesn't break a line at a hyphen.
- "Fix first" on the timeline no longer repeats each finding's own path and line at the start of its message, since the card shows them underneath: "This line is ticked as done, but … does not exist."
- A project whose docs describe no architecture gets a home picture of what its docs are: the six biggest doc kinds with counts and bars in their colours, each opening the doc map, instead of a note that there are no components and a "0 components" chip.
- The doc map of a big repo opens on its README at a readable size instead of fitting every doc on screen (on monicahq/monica, 2,042 docs came out as hairlines). Small maps still show all of it. Doc titles keep to one line with an ellipsis and show in full on hover; two lines pushed the path and counts out of the card.
- Big architectures stay readable. The map opens no smaller than 70%, so a 60-part project shows its middle at a size the cards can be read, to pan from, instead of all of it as specks. Past 40 arrows, they are drawn faintly until a part is hovered or picked. The home picture centres on a part with arrows both ways and hides a side's label when that side is empty. Tried on a made-up project with 60 components and 120 arrows.
- A vision or pitch doc's sections ("The problem", "One-liner", "Who it is for", "Core principles", "What makes it different") are no longer read as features, and a vision doc is not taken for a spec of one feature. Forma's own docs now show no features, which is right: they have no spec. The home picture leaves out a feature count of zero.

### 2026-12-10

- The home page no longer shrinks the whole architecture into its picture, which turned big projects into specks. It shows one part at a readable size: the most connected one in the middle, what uses it on the left and what it uses on the right, at most five a side with "and N more". Clicking a neighbour moves to it, "Back to …" returns, and clicking the middle opens it in Architecture. On a phone the neighbours stack above and below, two to a row.
- Checks says "Nothing disagrees" when there is nothing to report, instead of "No checks match", and names the search when one finds nothing.
- A part drawn only in a diagram is described by the line that defines it elsewhere in its doc, such as a table row ("Verification: `src/verify/` …"). A quoted line that ends in a colon brings the first items of its list along, and decision records' fields read as sentences ("Context: …").
- Test fixture folders (`fixtures`, `__fixtures__`, `testdata`) are no longer read as the project's docs or code (decision 017). On forma itself the two false discrepancies between sample docs are gone.
- "What should I build next?" reads the roadmap: the first milestone with tasks left, how many are left, and those tasks, cited. "What's left?" still lists the requirements not built. The reader prefers the project's own docs to the sample projects in tests and examples, and no longer quotes a Mermaid diagram as a part's own words.
- The built-in reader describes a named part in plain words: what it is and where it stands, what it uses and what uses it, a feature's requirements ticked or not, a component's own lines, and any disagreement with the code. File references in an answer are links. Ask starts with broad questions (what is this project about, what to build next, how a feature works), and does not repeat the same description below.
- Rescan is a small icon in the bar that spins while the project is read again; Forma already does this on its own when files change.
- Features, Checks and the other list-and-detail views work on a phone again: the detail no longer leaves a band of empty space under the list, and the list shows all its groups.
- Ask no longer offers to connect a model: the reader answers, and a model is used only if the environment or a running Ollama provides one. The setup endpoint and the saved key file are gone. The "Live" dot in the bar is gone too; the bar still says briefly when the project changed and was read again.

- Forma's own reader answers Ask with no model and no key (decision 016): it works out what kind of question it is, ranks the docs' sections, and quotes the lines that answer, cited, with the same live steps as the model agent. "What's the spec?", "How long do sessions last?" (both disagreeing lines), "What should I build next?" and "What is this project about?" all get answers now. Connecting a model is a link under the answer instead of a card in the way.
- Choose a folder with the system's own dialog: "Choose a folder" is the first thing in the open screen and dialog, and the server opens Finder's (or Windows', or zenity's) folder picker. A GitHub link or a typed path still work below it.

- Ask is now answered by an agent when a model is connected (decision 015): it searches and reads the docs and code through read-only tools, shows each step as it happens, and answers in a few sentences that cite `path:line` as links. Free providers: Groq, Google Gemini and OpenRouter with a key pasted on the page (checked, then kept in `~/.config/forma/agent.json`), or Ollama with none. The rule-based answers stay underneath and are what you get without a model. Tested with a stand-in provider (tool calls, the step limit, refused keys, the saved file's mode) and in headless Chrome.
- "Open project" is now a button in the bar and a link on the home page, not only the project name.
- Dots next to labels stay round: the timeline's entity chips drew them 10×7, and several others could be squeezed by long text.

- Open any folder or GitHub repo from the app: `forma serve` no longer needs a path. With none it opens a welcome screen with one field for a GitHub URL (a branch or folder in one works too) or a folder, and the project name in the bar opens the same form in a dialog to switch, with recent projects. The server gained `POST /api/open` (decision 014), with tests for opening, switching, a bad path and a foreign origin. Checked in headless Chrome: welcome, opening the medium fixture, switching to the small one.

- What to do next opens the Timeline view: what to fix, what is next on the roadmap and what is not built yet, above the milestones.
- Architecture as layers: a Map/Layers switch on the Architecture view shows the 3D stack. The plates drop in one after another and fan open; a list on glass names each layer, and picking one (or clicking a plate, scrolling over the stack, or the arrow keys) lifts it, peels the layers above away and rings what it uses below, with its caption from the docs. A tile opens that part on the map (decision 013).
- The home page is short again: the hero with the small map, the ways to read it, and questions to try. The stack and what to do next move to the views they belong to. Standard load-in motion: the bar settles in, each view fades up as you open it, the hero comes in line by line, and the current tab's pill slides to the tab you pick.
- What to do next, on the home page (now at the top of the Timeline): three glass cards built from the docs and the checks. Fix first (where docs and code disagree, opening the line), build next (tasks left in the first unfinished milestone) and not built yet (requirements the docs leave open, with their feature). Each lists four and links to the rest.
- Dig into the stack, on the home page (now the Layers mode of Architecture): the project as glass plates in 3D, from what it does (features) and what people see (design) through the components, one plate per level of how deep they are used, to the decisions underneath (`web/src/stack.ts`). Scrolling the captions lifts one plate at a time, peels away the plates above it, and rings what it uses in the plates below. Each caption is built from the docs: "Used by API server. Job queue uses Mailer." It ends with the tour.
- Liquid glass and scroll motion (decision 012): the top bar floats over the content as frosted glass, and so do the legend, zoom, inspector and tour card; the doc panel floats as a card. Sections rise into place as they scroll in, in every view. On the home page the map tilts toward the pointer with its chips floating above it, and a soft glow drifts behind the hero.
- Logo and favicon: three stacked plates, apricot over lilac over sky, the same picture as the stack. It tilts when you hover the wordmark.
- New look and a home page (decision 011):
  - Figtree and Geist Mono replace IBM Plex. Surfaces are near white and neutral; each doc kind and entity type has a pastel swatch after Figma's hues, drawn as a small gradient dot beside its label instead of a colored folder tab. Controls, tabs, search and chips are pills; cards have soft corners and light shadows; the canvas has a dot grid.
  - A feature's header is a soft gradient of its swatch; the Ask box is a large pill; the highlighter and the tour's progress are apricot.
  - The app now opens on a home page: one sentence of what the docs describe, with the project's own counts, the architecture drawn small on an apricot panel (it draws itself once, column by column), "Take the tour" and "Ask a question", a picker for the views (Architecture, Features, Timeline, Checks, Docs) with figures for each on a panel that changes color with it, and questions to try. The wordmark returns to it.
- Changes spread step by step:
  - Architecture: selecting a card lights what a change to it reaches in the order it reaches it, one step every 220 ms: the highlighter swipes each name and each arrow lights as the change crosses it. On a selected card a pulse runs against the arrows, from what changed to what uses it. Hovering shows the same order without the pulse.
  - Ask: an impact map builds as the change spreads. What changed first, then each link draws itself toward the next column before that column appears.
  - Arrows show their direction in both: in the tour the pulse runs toward what is used, in an impact it runs back along the way a change travels.
- New phase 6, explain the project, before write-back: Forma's first job is to make a project's architecture clear and easy to follow, with motion that explains (decision 010).
- Guided tour of the architecture ("Walk me through it" on the Architecture view):
  - Steps come from the model (`web/src/tour.ts`): the big picture (what the docs describe, how to read an arrow), then from the components nothing else uses, along what each one uses, breadth first, to the decisions behind them; then what the features rely on, and what nothing connects to. Long walks are cut at 12 stops and summed up.
  - Each stop moves the camera to its cards, outlines them and swipes their names with the highlighter, dims the rest, and runs a pulse along the arrows it follows toward what they use. The caption says it in plain words, quotes the doc where it says more ("Sessions live in Postgres and expire after 7 days."), and cites the lines.
  - Back, Next, the progress bar and the arrow keys move between stops; Escape ends the tour and shows the whole map again. With reduced motion, the camera jumps and nothing moves.

### 2026-12-09

- Answers in the web app, which finishes phase 5:
  - An Ask tab with a question box and questions built from the project's names. The answer says what the question was read as, sums it up, and lists items with why each is there and links to its doc and code lines (opening the doc or code panel at the line).
  - An impact answer is drawn as a map: what changed, then what it reaches column by column, joined by the relations the change followed, in highlighter yellow. "Show Database in Architecture" opens the view with the same impact highlighted; a gap answer for a feature opens it in Features.
  - The question lives in the URL (`#/ask?q=…`), so answers can be linked and the back button returns to them. It is asked again after every scan.
  - On monica, "what uses groups?" reaches 84 items; the map shows the first seven in each column and says how many more.
- Questions over the project model (`src/query/`):
  - `forma ask <path> "<question>"` answers in the terminal; `GET /api/ask?q=` answers for the web app, and `GET /api/questions` suggests questions built from the project's own names. Each answer says what the question was read as, sums it up in a sentence, and lists items with why each is there and the doc or code lines it comes from.
  - Impact: "What is affected if I change the database?" lists what uses it (API server, Web app, Authentication, Tasks) with the chain for each ("Uses API server, which uses Database"), the tasks and milestones that plan them, the progress entries that mention it, and the docs and code to review. Also for a doc ("what breaks if I change docs/adr/001-use-postgres.md") and a source file (the doc statements verification matched to it).
  - Gaps: "Which requirements aren't implemented?" groups requirements as contradicted by the code, matching no code, partly in the code, and not done yet; "What's left in Authentication?" and "what's left in v0.2: beta" narrow it to a feature or milestone. On monica, "what's left in webauthn?" lists 55 requirements: one matches no code, 30 partly.
  - Lists ("Which features are in progress?", "What's planned in v0.2: beta?") and questions about one thing ("Tell me about the API server", "what does docs/spec.md say", "tell me about app/Models/Contact.php").
  - Rules read the question (decision 009). Names are found as phrases, or by their rarest words ("webauthn" for WebAuthn Authentication); a question that names nothing and asks nothing known gets suggestions instead of a guess.
  - Verification now also records requirements and tasks whose words match no code (`unmatched`), for gap analysis.
  - Fast enough to answer as you type: on monica, impact for all 318 features takes 68 ms and gaps 7 ms.

### 2026-12-07

- Re-running on change, which finishes phase 4:
  - `forma serve` scans again when files in a local folder change, including commits and checkouts. Changes to ignored files, editor swap files and dependency folders don't count, and a burst of saves gives one scan. If files change during a scan, it scans once more.
  - For a GitHub repo it checks the branch for a new commit every 2 minutes and scans again when there is one.
  - Open pages are told over server-sent events (`/api/events`): they reload the data, and the top bar shows "Updated: docs/architecture.md changed" for a few seconds, then "Live".
  - `--no-watch` turns it off; the Rescan button still works.
- Verification in the web app:
  - A Checks tab, with the number of discrepancies on it. Findings are grouped by kind and then by doc (with the doc's feature). Each shows the doc's words, what the code or the other doc says (`≠ SESSION_TTL_SECONDS = 7 * 24 * 60 * 60`), and the message, with links to both lines. The tab's search filters findings.
  - Feature workspace: requirements and tasks show "Found in code", "Partly in code", "Code disagrees" and the like, linking to the code. A feature lists its discrepancies under its title, the feature list shows a count, and "What the docs state" says whether the code agrees with each row.
  - A code panel opens source files at the line verification points to, and lists the doc lines that point at the file. The server's `/api/file` only serves files the scan saw; for GitHub sources the clone is kept while the server runs.
  - On monica the Checks tab shows 389 discrepancies across the spec folders and opens quickly.
- Checks against the code (`src/verify/code.ts`), with all five statuses:
  - Stated values against config values: "Session expiry: 24 hours" in the medium fixture's spec is contradicted by `SESSION_TTL_SECONDS = 7 * 24 * 60 * 60`, and the architecture doc's "7 days" is verified. On monica, 13 values in the self-hosting guide (`SESSION_LIFETIME: 120`, `AUTH_PASSWORD_TIMEOUT: 10800`, …) are verified against `config/*.php` and `.env.example`.
  - File paths named in docs: a ticked task whose file does not exist is missing, prose in a living doc naming a missing file is stale, and a ticked task whose files exist is verified. A file in the same folder with nearly the same name is offered as the likely rename.
  - Requirements and tasks matched to the source file that shares most of their words, weighted by rarity. Evidence only (verified, partial), never an alert.
  - The cli prints counts and the first 20 discrepancies.
- Phase 4 exit criterion met on monicahq/monica. Forma flags ticked spec-kit tasks whose files are not in the code, for example:
  - specs/073 T015 works in `app/Actions/DeliverNotification.php`; the file is now `DeliverNotifications.php`.
  - specs/003 creates `resources/docs/api/02-health.php`, `03-authentication.php`, …; the API docs were renumbered (`10-health.php`, `02-authentication.php`).
  - specs/002 T056 writes `tests/Unit/Actions/DestroyPasskeyTest.php`, which does not exist.
  - In all, 388 ticked tasks name files that are not there, and 5,055 ticked tasks' files were found. Prose mentions count only in living docs: agent tooling names files it creates as it runs, a feature folder's research describes the code as it was, and logs, databases and keys are made at runtime. That leaves one stale mention.
  - A first version also called non-code tasks ("Walk the panel with a screen reader") missing; word matching no longer raises alerts (decision 008).
- Doc-vs-doc conflicts (`src/verify/`):
  - Docs' stated amounts are read as claims: table rows such as "Session expiry | 24 hours" and amounts in sentences such as "expire after **7 days**" or "after 5 failed attempts". Time, size, percentages and counts (with what they count) are understood, including number words ("seven days").
  - Two claims about the same setting with different amounts are flagged, citing both lines. The cli lists them under "verification".
  - The medium fixture's spec (24 hours) and architecture doc (7 days) are flagged.
  - Tested on monica: the first version flagged 1,034 conflicts, almost all false. Rules that fixed it are in decision 008. It now flags none there.
- Code index (`src/code/`), the first step of verification:
  - `scan()` now also reads the repo's source code and returns `code`: the files read, every file path, symbols, routes and config values, each with its file and line. The cli prints a one-line summary.
  - Regexes per language: TS/JS, Python, Go, PHP, Ruby, Java, Kotlin, Rust, C#, Swift, and the script block of Vue and Svelte files. Routes from the common frameworks, including Next.js and SvelteKit file routes.
  - Config values keep only literals, and durations are read in the usual library spellings with their unit, so a value can be compared with a doc later: `SESSION_TTL_SECONDS = 7 * 24 * 60 * 60` reads as 604,800 seconds, `env('SESSION_LIFETIME', 120)` as 120.
  - Test files give symbols only. Comment lines and empty defaults (`= null`) are skipped.
  - Ingestion lists every non-ignored file, so the code index does not walk the repo again.
  - The medium fixture has a small Fastify app now. Its session lifetime (7 days) agrees with the architecture doc and contradicts the spec (24 hours), for the verification steps to find.
  - On monicahq/monica: 3,999 source files, 24,405 symbols, 891 routes and 2,894 config values. The scan still takes about 8 s.

### 2026-12-06

- Phase 3 exit criteria met: the feature workspace works on a real repo (monicahq/monica, spec-kit, 2,025 docs). For example "WebAuthn Authentication" shows its status, 117 of 122 tasks done grouped by phase, 55 requirements and the 9 docs of its folder, each line linked to its source. That repo links no design or architecture docs to its features, so those columns stay empty there. The medium fixture covers them (login form preview, API server dependency).
- Feature workspace, from the real-repo test:
  - A summary row under the title: requirements, tasks done, dependencies, docs.
  - A Tasks section in the main column, grouped by phase or milestone. Finished groups are collapsed, with a count.
  - The progress label says whether it counts requirements or tasks. Requirements with no checkbox show a plain bullet instead of an empty box.
  - The docs list shows four and folds the rest behind "and N more".
  - The feature list is grouped by status (in progress, not started, done, no status yet), with counts.
- More fixes from the monica test:
  - Docs written from one template share section headings ("Not done yet", "Decisions taken while building it"). A heading that is a "feature" section in 4 or more specs is now treated as template structure: it is dropped, and a doc left without features becomes one feature named by its title.
  - Numbered files (`032-group.md`, "032. Group") count as ADRs only next to ADR headings or in an ADR folder; before this, 78 data-model docs were decisions. Status suffixes in file names (`-in-progress`, `-not-yet`, `-done`) no longer decide the kind.
  - Everything under `.specify/` is spec-kit tooling, even its extensions' changelogs. `changelog/` folders mean changelogs.
  - A changelog or progress doc that is one entry (`changelog/2026-11-18-….md`, dated by front matter or file name) becomes one dated entry.
  - Loose checklists are not matched to features by a shared word: only roadmap and plan tasks are matched by name. Long paragraphs must contain a whole requirement to mention it. In feature folders, research docs' "Decision" sections stay part of the feature, not ADRs. A spec section heading of more than four words, or one about a user story, is not a UI component.
- Feature folders (`src/model/folders.ts`), found by testing on a real spec-kit repo (monicahq/monica: 2,025 docs, about 220 spec folders). Before this, template headings such as "User Scenarios & Testing _(mandatory)_" became features and merged across every spec, and task phases became 800 global milestones.
  - `specs/<NNN-name>/` and `.kiro/specs/<name>/` folders are one feature each. The spec file (`spec.md`, `requirements.md`) gives its name ("Feature Specification: Groups" → Groups), requirements, facts and UI sections. `tasks.md` and `plan.md` checkboxes become the feature's tasks with their phase, not milestones. Other docs in the folder (research, data model, contracts, checklists) count as describing it.
  - Two folders never merge into one feature, even with similar names, and a folder's tasks are not matched to other features by name.
  - Requirements without checkboxes (spec-kit's "FR-001: System MUST …") no longer count as not done: progress then comes from tasks, and `progress.of` says which.
  - Templates (`templates/` folders, `*-template.md`) are skipped. spec-kit's `.specify/` tooling is classed as agent instructions, and a folder's tasks and plan files as plans. More spec-kit section headings count as generic.
  - Result on monica: 250 features (218 confident) instead of 2,173, 1 milestone instead of 808, and Groups reads as one feature from its 8 docs with 43 of 45 tasks done. Scanning takes about 9 s.
- Default view per entity and doc (`entityRoute` and `docRoute` in `web/src/model.ts`):
  - Every link to an entity opens it where it is shown best. Features go to their workspace, a requirement to its feature, roadmap tasks, milestones and progress entries to the timeline, and components, design components and decisions to the architecture view. A task outside any milestone opens the feature it tracks, and anything else opens its source line.
  - The doc panel has a "Show in …" button for docs that feed a model view, starting from the doc's main entity: a spec opens on its first feature, a roadmap on its first milestone, an ADR on its decision. A doc's own kind decides the view when it contributes to it; otherwise the view it contributes most to wins.
- Component preview (`web/src/uiSpec.ts`, `web/src/components/UiPreview.tsx`):
  - Bullets that describe a UI component are read as UI elements, for example `Heading: "Welcome back"`, `Email address field`, `Primary button: "Sign in"` and `Link: "Forgot password?"`. Checkboxes, toggles, dropdowns, text areas, images and tabs are covered too. Sentences that describe behaviour are kept as notes instead of being drawn.
  - Components without such bullets are drawn from their name and description ("Button: primary and secondary variants" gives two buttons).
  - The sketch uses the design system's own tokens (accent color, corner radius, font) and says which ones. Clicking a sketched element opens its source line.
  - Shown in the feature workspace's Design column and in the details of any design component.
  - Specs now count too: a UI-named section of a feature ("Sign-in screen", "Checkout page") with bullets becomes a UI component that the feature is designed in. Design components keep their section's first paragraph as a description.
- Project model additions:
  - A component section that names a feature or another component now relates them. For example, "API server … Handles auth and tasks" gives Authentication and Tasks a `depends_on` on API server (confidence 0.5, citing the line).
  - Design tokens: token tables in design-system docs (a token/name column and a value column, or keys like `color.primary` and `--color-bg`) become `model.tokens`, each with its own line. The cli counts them.
  - Table facts now cite their own row's line instead of the table's first line.

- Phase 2 exit criteria met: in `forma serve`, clicking "Authentication" in the features view shows everything the docs say about it, each line linked to its source. The features view is a first version of the phase 3 feature workspace.
- Timeline view in the web app (`web/src/components/TimelineView.tsx`):
  - Roadmap milestones are columns along a rail, in roadmap order and grouped by roadmap doc. The rail and its markers show each milestone's status and how much of it is done. Each column lists its tasks with their checkbox state and the features or requirements they track.
  - Below it, the progress log runs newest first. Each bullet shows the entities it mentions as chips, plus its source line.
  - Selecting a milestone, task or entry opens its details (planned in, tracks, mentions, sources). Chips for features and components open them in their own views, and a requirement opens its feature.
  - Search matches task names and progress bullets.
- Architecture view in the web app (`web/src/components/ArchitectureView.tsx`, `web/src/archGraph.ts`):
  - A canvas of components, design components and decisions, plus the features that point at them, laid out left to right. Line styles tell the relations apart: solid for "uses", dashed for "designed in", dotted for "decided by". Entities with no relations sit below the map.
  - Selecting or hovering an entity marks everything a change to it would affect with the highlighter, keeps what it relies on visible and dims the rest. Impact follows `depends_on`, `designed_in` and `decided_by`, so changing ADR 001 reaches Database, API server and Web app.
  - The inspector (`EntityDetails.tsx`) shows what the docs say about the entity, what a change affects, every direct relation under a plain verb ("Used by", "Decided by", "Mentioned in"), and where it comes from, each with a `file:line` link.
  - The legend filters entity types. Search matches names and aliases, and Enter selects the first match. Links from the features view open entities here.
  - On small screens the top bar puts the view tabs on a second row and the inspector becomes a bottom sheet.
- Features view in the web app (`web/src/components/FeaturesView.tsx`, `web/src/model.ts`):
  - Lists features with progress bars, with low-confidence ones under "Possible features".
  - Clicking a feature shows its status, progress and the docs that describe it, its requirements with the tasks that plan them and the progress entries that mention them, the facts the docs state, the progress log, design (UI components), components it depends on (with their decisions) and the milestones it is planned in.
  - Every item has a `file:line` link that opens the doc panel scrolled to that line and briefly highlights it.
  - Views have their own URLs (`#/features?entity=…&doc=…&line=…`, `web/src/route.ts`). The old `#doc=` links still work, and back/forward move between views.
- Project model (`src/model/resolve.ts`), included in `scan`, `--json` and `/api/scan`:
  - Merges same-named features, components, UI components and milestones across docs (never two sections of the same doc), including diagram ids such as `db` → Database.
  - Relates entities through nesting (`part_of`, `scheduled_in`), diagram arrows, links into another doc's section (`depends_on`, `designed_in`, `decided_by`, `tracks`, `references`) and name mentions. Roadmap tasks track features and requirements, and progress entries mention what they touched.
  - Rolls up status and progress for features and milestones. A feature that other docs point at gains confidence.
  - Every entity and relation keeps its sources (file, lines, evidence) and a confidence. Comparisons are indexed by token: a synthetic repo with 600 specs, 3,000 features and 12,000 requirements scans in about 2 s.
  - The cli prints a model summary with each feature's status and progress, flagging low-confidence ones as possible features.
- Entity extraction (`src/model/extract.ts`), rule-based and per doc:
  - Spec sections become features, and their checkboxes and requirement bullets become requirements (low confidence if a feature has no requirements). Tables become facts. A spec with only generic sections, or a `.kiro/specs/<name>/` folder, is one feature.
  - Architecture docs give components from sections under a Components heading and from Mermaid flowchart boxes, with arrows as `depends_on`.
  - Design systems give UI components with their bullets.
  - Roadmaps and plans give milestones with tasks and exit criteria.
  - Progress logs and changelogs give dated or versioned entries.
  - ADRs and decision logs give decisions with status and date. Leftover checkboxes become tasks.
  - Every candidate keeps its file, lines, section and the rule that produced it.
  - Name matching (`normalize.ts`: stop words, stemming, aliases like auth→authentication and db→database) and a small Mermaid flowchart parser (`mermaid.ts`) support this.
- Parser now also records every list item (text without nested lists, checked state, depth, ordered, section, lines) and every paragraph outside lists, so model extraction can read requirements, statuses and dates.

### 2026-12-05

- Mermaid diagrams render inside the doc panel (`web/src/mermaid.ts`, `MermaidBlock.tsx`). Mermaid loads on demand in its own chunk, runs in `securityLevel: "strict"` and is themed to match the map. Each diagram has show-source and open-full-size buttons. Broken diagrams show the parse error with the source instead of a blank. Added `test/fixtures/messy/diagrams.md` (one valid diagram, one broken, one non-mermaid block).
- Phase 1 exit criteria met: `forma serve <repo>` shows how its docs connect.
- Web doc map (`web/`, decision 005): React Flow canvas on a graph-paper background. Docs are cards with a colored tab for their kind, laid out left to right with dagre, and unlinked docs sit in a grid below. Hovering or selecting a doc marks its connections with a yellow highlighter. Clicking a doc opens a side panel (a bottom sheet on mobile) with an open-in-VS-Code or view-on-GitHub link, line/word/task stats, why the doc got its kind, links to and from it, a clickable outline, front matter and the rendered doc. Internal links in the rendered doc navigate the map, including `#section` jumps. The legend doubles as a kind filter, with a toggle for linked non-doc files, and broken links show in red. Also has search, rescan, deep links (`#doc=path`), keyboard focus and reduced-motion support. Checked with headless Chrome screenshots at desktop and phone sizes.
- `forma serve <path | github-url>` (`src/server/server.ts`): scans once, then serves `GET /api/scan` (docs without text, graph, broken links), `GET /api/doc?path=` (one doc with its raw text) and `POST /api/rescan`, plus the built web app from `dist/web` with an app-shell fallback. Binds to `127.0.0.1` only, uses the next free port if 4321 is taken, blocks path traversal, and supports `--port` and `--open`. GitHub sources now record their `subpath`, so links back to GitHub can be built.
- Doc graph (`src/graph/docgraph.ts`): docs are nodes and explicit links are edges. Repeated links between the same pair of docs are merged into one edge that keeps each link's text, fragment, section and source lines. Folder links resolve to the folder's `README.md`/`index.md`. Non-doc targets become `file` nodes and broken targets become `missing` nodes. Docs with no doc-to-doc links are listed as orphans. `forma --mermaid` prints the doc map as a Mermaid flowchart grouped by folder, and the default output gains a graph summary.
- Doc classification (`src/classify/classify.ts`): rule-based, no LLM. Kinds: readme, spec, plan, roadmap, architecture, design-system, progress, adr, agent-instructions, changelog, guide, other. Signals: exact file names, name words, folders (`adr/`, `specs/`, `.kiro/specs/`, `.cursor/rules/`, `.claude/`), and content (ADR headings, milestone/phase headings, dated entries, requirement headings, diagram blocks, design tokens and hex colors, task density). Front matter `kind`, `type` or `forma.kind` overrides the rules. Every result has a confidence and the reasons behind it. The cli shows each doc's kind and a count per kind.

### 2026-12-03

- Fixture repos in `test/fixtures/`: `small`, `medium` (Taskflow: spec, architecture, design system, roadmap, progress, ADR and agent files, with a deliberate session-expiry conflict, 24h vs 7 days, for later verification work) and `messy` (setext headings, CRLF, MDX, bad front matter, duplicate/unicode headings, empty files, broken and out-of-root links, gitignored drafts). Snapshot and assertion tests cover all three.
- Phase 0 exit criteria met: `forma ./some-repo` prints a structured dump of every doc and its sections.
- `forma` cli (`src/cli.ts`, `src/scan.ts`, `src/format.ts`): `forma <path | github-url>` prints every doc with its title, stats, task progress and heading outline with line ranges, plus broken internal links. Supports `--json`, `--depth`, `--exclude`, `--no-gitignore`, `--keep-clone`. Tested on this repo and a real public GitHub repo.
- GitHub ingestion (`src/ingest/github.ts`): parses repo URLs (`https://`, `git@`, `github:`, `/tree/<ref>/<path>`, `#ref`), shallow-clones with the user's own git credentials into a temp folder, records the commit SHA, then reuses the local walker. `ingest()` accepts either a local path or a GitHub URL.
- Markdown parser (`src/parse/markdown.ts`): front matter, a section tree with unique slugs and line ranges, links (internal/external/anchor, reference-style, resolved to repo paths), task checkboxes, code blocks and tables. Every element carries a `SourceAnchor` (file + lines).
- Switched from npm to pnpm after npm repeatedly dropped native bindings (decision 004).
- Local folder ingestion (`src/ingest/local.ts`): walks a folder, collects `.md`/`.mdx`/`.markdown` files plus agent files (`.cursorrules`, `.cursor/rules/*.mdc`), respects root and nested `.gitignore`, skips vendored/build folders, symlinks and files over 2 MiB.
- Set up the TypeScript project: tsconfig, eslint, prettier, vitest and npm scripts (decision 003).
- Wrote the initial project docs in `agents-kit/`: vision, positioning, architecture, decisions, roadmap, progress and agent conventions.
