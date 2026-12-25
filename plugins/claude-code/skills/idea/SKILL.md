---
name: idea
description: Write the docs for a project idea with Forma, before any code. Use when the user has an idea to build, opens a folder with .forma/idea.json in it, or asks to plan a new project, write its spec, architecture or roadmap.
---

# Write the docs for an idea

Forma gave the idea its form: what it does, the parts it probably needs, what is still undecided, and the Markdown docs to write. Your job is to write those docs, in the outlines Forma asks for, so that Forma can draw the project from them and the user can check them.

1. Call Forma's `idea_brief`. If it says there is no idea in this folder, ask the user to describe the project in a sentence or two, then call `shape_idea` with their words, unchanged.
2. Call `open_questions`. Ask the user each one, in your own words, with the likely answers as options. Never decide one for them. Record what they say with `record_answer`, in their words. If they don't know yet, say what you will assume and write it down in the docs as open.
3. Write each doc the brief lists, at the path it gives, following its outline exactly: the headings, the lists and the diagrams are what Forma reads. Use the user's names for things. Where the brief offers a part or a feature you think is wrong, say so and why before you write it down.
4. Call `check_docs`. Fix every doc it reports as missing or off, then call it again, until every doc is written.
5. Tell the user what you wrote, what is still open, and that the idea page in Forma shows the same.

Write no code in this step, unless the user asks for it.
