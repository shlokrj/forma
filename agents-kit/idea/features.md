# More for ideas: a brainstorm

Status: ideas, not commitments. The ones marked **next** are in phase 9 of the [roadmap](../roadmap.md); the rest wait until someone wants them. Sizes are rough: S is a day or so, M a few days, L a week or more.

Every one keeps Forma's rules: what Forma shows comes from the idea's own words, a model's structured answer or Forma's rules, and it says which; with nothing to go on it says nothing (no information beats wrong information).

## Getting the idea right

### Talk it through (next, M)

Amro asks the open questions one at a time, as a conversation, with the likely answers as chips, and fills in the form as the user answers. Many people find answering easier than describing. It builds on Questions and Amro, which exist.

### What is still vague (next, S)

Point at the words the idea uses but never pins down ("users", "fast", "secure", "notifications") and ask about each. Rules can find most of these, the way `conventions.ts` finds agent rules.

### Where the idea disagrees with itself (M)

"Works offline" and "syncs live between phones"; "no accounts" and "each person sees their own list". Flag the pair, quote both, and ask which wins. Rules first, a model where one is connected.

### First version and later (next, M)

Each feature gets a place: the first version, or later. The roadmap the agent writes follows it, phase by phase, and the map shows the first version on its own. This is the single biggest help to people who are new to building, who try to make everything at once.

### The hardest part (S)

Name the one or two things most likely to go wrong (a real-time sync, a payment flow, reading audio) and suggest proving them first, with a small spike in the roadmap. Only from what the idea says, never a generic list.

## Seeing it

### Screens and how people move through them (L)

From the features, the screens the app needs and the path between them ("sign in, the list, add a chore, mark it done"), drawn as boxes and arrows in Forma's map style. A doc for the flows becomes one of the files to write.

### What it stores (M)

From the parts and features, the things the app keeps (a chore, a person, a home) and how they relate, as a small map. The agent writes it into the architecture doc, in a shape Forma reads back.

### Versions of the idea (M)

Each time the form is shaped again, keep the one before. Show what changed (a feature added, a part gone, a question settled) and go back to any of them. The draft already knows when it is out of date (`shapedFrom`).

## Taking it further

### Share an idea (next, M)

A link that carries the draft in its fragment, so the hosted server never sees it, as in [agent-link.md](agent-link.md). A friend opens it and sees the same form; a later step could let them leave notes on it.

### Start from something you already have (M)

Paste a chat, a doc, a list of notes or an issue, and Forma shapes the idea from it, keeping the user's words where it quotes them. Longer inputs need a higher limit than `MAX_IDEA` (4000 characters) or a summary step.

### A gallery of starters (S)

"Or try one" has examples already. Turn them into a small gallery of real kinds of projects (a phone app, a browser extension, a CLI, a bot, a small game) with a sentence each, so people see what a good idea description looks like.

### Choosing the tools (M)

When the idea leaves the stack open, ask about it as a question with reasons for each answer ("Expo, if it should be on phones soon"), and the docs say what was chosen and why, as a decision. Never pick one silently.

### Starter docs without an agent (S, needs a decision)

Write skeletons of the picked files, in the shapes Forma reads, filled with what the form already knows, as a download. Decision 021 says Forma does not write the docs itself, because the agent is better placed to, so this needs a decision before it is built: is a skeleton writing the docs, or only handing over the outline?

## How to pick

Start with what makes the agent link worth using and what helps the most people get the idea right: talk it through, what is still vague, first version and later, and sharing. Seeing it (screens, data) is the most fun, and the largest; it comes after the agent link exists, since then the agent can write those docs too.
