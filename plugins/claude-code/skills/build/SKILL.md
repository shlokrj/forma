---
name: build
description: Build a project from its docs, one step at a time, with Forma saying what is next. Use when the user asks what to work on next, to continue building, or to implement the roadmap.
---

# Build from the docs

1. Call Forma's `next_step`. It answers in a fixed order: docs still to write, then where the docs and the code disagree, then the work left in the roadmap's next milestone, then requirements not checked off.
2. Do what it says, one piece at a time, as the docs describe it. Each piece comes with the doc line it is from: read that line and the section around it first.
3. When a piece is done, tick it off where the docs list it (the roadmap's checkbox, the requirement's), and add a line to the progress log if the project keeps one.
4. If building shows a doc is wrong, change the doc, and say why in it, before going on.
5. Call `next_step` again, and stop to check with the user at the end of each milestone.
