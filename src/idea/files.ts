/**
 * The Markdown files a project may need, what each is for, and the outline Forma's rules read
 * exactly. `files.test.ts` scans docs made from these outlines, so the prompt never asks for a
 * shape Forma can't draw.
 */
import type { IdeaFile } from "./types.js";
import type { Signal } from "./signals.js";

interface FileKind extends Omit<IdeaFile, "picked"> {
  /** Every project gets it. */
  core?: boolean;
  /** Suggested when the idea has one of these. */
  when?: Signal[];
}

export const FILES: readonly FileKind[] = [
  {
    path: "docs/vision.md",
    kind: "other",
    core: true,
    why: "Why this should exist and who it is for, so later choices have something to answer to.",
    covers: [
      "The problem, and how people deal with it today",
      "Who it is for, the first group named exactly",
      "What it will not do",
    ],
  },
  {
    path: "docs/spec.md",
    kind: "spec",
    core: true,
    why: "What it does, as requirements an agent can build and you can check off.",
    covers: [
      "Each feature under its own heading, with requirements that can be checked",
      "What happens when there is nothing yet, or something goes wrong",
    ],
    shape: `# Spec

{What it is and who it is for, in a sentence.}

## Features

### {Feature name}

{What someone can do with it.}

- [ ] {Something you can see working or not}
- [ ] {Another}`,
  },
  {
    path: "docs/architecture.md",
    kind: "architecture",
    core: true,
    why: "The parts and what uses what, so code lands in the right place.",
    covers: [
      "A diagram of the parts with an arrow from each to what it uses",
      "Each part: its job, and what it is built with",
      "How one action travels through the parts, start to finish",
    ],
    shape: `# Architecture

\`\`\`mermaid
flowchart LR
  a[{Part}] --> b[{Another part}]
\`\`\`

## Components

### {Part}

{Its job in a sentence, and what it is built with.}

### {Another part}

{The same.}`,
  },
  {
    path: "docs/roadmap.md",
    kind: "roadmap",
    core: true,
    why: "The order to build in, so the agent does one working step at a time.",
    covers: [
      "A first milestone small enough to use in days, not weeks",
      "Each milestone's tasks, and how to tell it is done",
      "What is left for later",
    ],
    shape: `# Roadmap

## Milestone 1: {Name}

- [ ] {A task}
- [ ] {Another}

**Done when:** {what someone can do that they couldn't before}

## Milestone 2: {Next name}

- [ ] {A task}`,
  },
  {
    path: "AGENTS.md",
    kind: "agent-instructions",
    core: true,
    why: "The rules every coding agent reads first, so you don't repeat yourself each session.",
    covers: [
      "Which docs to read before starting work",
      "The commands to install, run and test",
      "Conventions to follow, and things never to do without asking",
      "Keeping the docs true: tick what is done, note what changed",
    ],
  },
  {
    path: "docs/design-system.md",
    kind: "design-system",
    when: ["web", "mobile", "desktop", "extension", "game"],
    why: "How it looks and behaves, so every screen feels like the same product.",
    covers: [
      "Colors, type and spacing as named values",
      "The pieces screens are made of, with their states",
      "How it should feel, in words that rule something out",
    ],
    shape: `# Design system

## Colors

| Token | Value | Use |
| --- | --- | --- |
| \`{token}\` | \`{#1a1a1a}\` | {Where it is used} |

## Components

### {Button}

{What it is for, its sizes and its states.}`,
  },
  {
    path: "docs/data-model.md",
    kind: "other",
    when: ["accounts", "payments", "data", "files", "realtime"],
    why: "What is stored and how it relates, which is the hardest thing to change later.",
    covers: [
      "Each kind of record, its fields, and what it belongs to",
      "What must never happen, such as two records for one thing",
      "What is deleted, when, and what goes with it",
    ],
  },
  {
    path: "docs/api.md",
    kind: "other",
    when: ["api", "library"],
    why: "What others can call, agreed before anything depends on it.",
    covers: [
      "Each call: what it takes, what it returns, and how it fails",
      "One complete example for each",
      "What may change later and what won't",
    ],
  },
  {
    path: "docs/commands.md",
    kind: "other",
    when: ["cli"],
    why: "Every command as someone will type it, which settles the design early.",
    covers: [
      "Each command with its options and a real example",
      "What it prints, and what it prints when it fails",
      "Where settings are kept",
    ],
  },
  {
    path: "docs/ai.md",
    kind: "other",
    when: ["ai"],
    why: "What the model is trusted with, and how you will know it does it well.",
    covers: [
      "What the model is asked to do, and what goes into each request",
      "What happens when it is wrong, slow or unavailable",
      "A set of examples to test against, good answers and bad ones",
      "What a request costs, and the limit",
    ],
  },
  {
    path: "docs/game-design.md",
    kind: "other",
    when: ["game"],
    why: "The rules and the feel of play, separate from how it is built.",
    covers: [
      "What a player does in the first minute",
      "The rules, and how someone wins, loses or finishes",
      "What gets harder or changes as they play",
    ],
  },
  {
    path: "docs/security.md",
    kind: "other",
    when: ["accounts", "payments", "sensitive"],
    why: "Who can see and do what, decided before there is real information to protect.",
    covers: [
      "Each kind of person and what they can see and change",
      "Which information is private, where it is kept and for how long",
      "Where passwords, keys and payment details are handled, and by whom",
    ],
  },
  {
    path: "docs/decisions.md",
    kind: "adr",
    why: "Why each big choice was made, so nobody undoes one by accident.",
    covers: ["Each choice made so far, with the reason and what was turned down"],
    shape: `# Decisions

## 001: {What was chosen}

- date: {2026-01-31}
- status: accepted
- context: {What made this a choice}
- decision: {What was chosen, and what was turned down}
- consequences: {What follows from it, good and bad}`,
  },
  {
    path: "docs/progress.md",
    kind: "progress",
    why: "A dated log, so a new session knows where the last one stopped.",
    covers: ["What was done each day, newest first, and what comes next"],
    shape: `# Progress

## Log

### {2026-01-31}

- {What was done}`,
  },
  {
    path: "README.md",
    kind: "readme",
    why: "The front page: what it is and how to run it, for people rather than agents.",
    covers: [
      "What it is, in two sentences",
      "How to install and run it",
      "Links to the other docs",
    ],
  },
];

/** The files for a project with these signals: suggested ones first, the rest there to add. */
export function suggestFiles(signals: ReadonlySet<Signal>): IdeaFile[] {
  const all = FILES.filter((f) => f.core || !f.when || f.when.some((s) => signals.has(s))).map(
    ({ core, when, ...f }): IdeaFile => ({ ...f, picked: Boolean(core ?? when) }),
  );
  return [...all.filter((f) => f.picked), ...all.filter((f) => !f.picked)];
}
