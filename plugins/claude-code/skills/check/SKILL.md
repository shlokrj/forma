---
name: check
description: Check a project's docs against its idea and its code with Forma, and fix what is off. Use when the user asks whether the docs are done, right or up to date, or after editing the spec, architecture, roadmap or decision docs.
---

# Check the docs

1. If there is an idea in this folder (`.forma/idea.json`), call Forma's `check_docs`. For each doc that is missing, write it from `idea_brief`'s outline. For each that is off, read Forma's note: it says what Forma read in the doc and what it expected. Change the doc to the outline, keeping what it says.
2. Call `doc_drift`. For each place the docs and the code disagree, read both lines and decide which side is wrong. Ask the user when you can't tell. Fix that side; when the docs change to match the code, say so in the doc (a decision, or the progress log) rather than editing quietly.
3. Call both again until they report nothing, or only what the user chose to leave.
4. Report what you changed, by file, and anything left open.
