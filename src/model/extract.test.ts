import { describe, expect, it } from "vitest";
import type { DocKind } from "../classify/classify.js";
import { parseMarkdown } from "../parse/markdown.js";
import type { DocTable } from "../parse/types.js";
import { extractDoc, rowAnchor, tokensIn } from "./extract.js";

const extract = (path: string, kind: DocKind, content: string) =>
  extractDoc({ ...parseMarkdown(path, content), classification: { kind } });

const summary = (x: ReturnType<typeof extract>) =>
  x.candidates.map((c) => {
    const parent = x.candidates.find((p) => p.key === c.parent)?.name;
    return `${c.type}: ${c.name}${parent ? ` <- ${parent}` : ""} (${c.status})`;
  });

describe("extractDoc: specs", () => {
  const spec = `# Product spec

## Overview

Generic intro, not a feature.

## Authentication

- [x] Sign in with email
- [ ] Reset password

| Rule | Value |
| --- | --- |
| Session expiry | 24 hours |

## Billing

### Requirements

- Users must be able to pay by card
- Invoices are emailed

### Notes

- Not a requirement
`;

  it("turns non-generic sections into features with their requirements and facts", () => {
    const x = extract("docs/spec.md", "spec", spec);
    expect(summary(x)).toEqual([
      "feature: Authentication (unknown)",
      "requirement: Sign in with email <- Authentication (done)",
      "requirement: Reset password <- Authentication (open)",
      "feature: Billing (unknown)",
      "requirement: Users must be able to pay by card <- Billing (unknown)",
      "requirement: Invoices are emailed <- Billing (unknown)",
    ]);
    const auth = x.candidates[0]!;
    expect(auth.facts).toEqual([
      {
        key: "Session expiry",
        value: "24 hours",
        anchor: expect.objectContaining({ startLine: 14, endLine: 14 }),
      },
    ]);
    expect(auth.confidence).toBe(0.8);
    expect(auth.ownsSection).toBe(true);
  });

  it("marks features without requirements as low confidence", () => {
    const x = extract("a.md", "spec", "# Spec\n\n## Search\n\nPeople can search.\n");
    expect(x.candidates[0]).toMatchObject({ type: "feature", name: "Search", confidence: 0.5 });
  });

  it("reads the headings under a Features heading as the features", () => {
    const x = extract(
      "docs/spec.md",
      "spec",
      "# Spec\n\n## Features\n\n### Swap turns\n\n- [ ] Both people are told\n\n### Reminders\n\nWords.\n",
    );
    expect(summary(x)).toEqual([
      "feature: Swap turns (unknown)",
      "requirement: Both people are told <- Swap turns (open)",
      "feature: Reminders (unknown)",
    ]);
  });

  it("treats a spec with only generic sections as one feature", () => {
    const x = extract(
      "specs/sso.md",
      "spec",
      "# Single sign-on\n\n## Goals\n\n- Users shall sign in with Google\n\n## Non-goals\n\n- SAML\n",
    );
    expect(summary(x)).toEqual([
      "feature: Single sign-on (unknown)",
      "requirement: Users shall sign in with Google <- Single sign-on (unknown)",
    ]);
    expect(x.docEntity).toBe(x.candidates[0]!.key);
  });

  it("names kiro specs after their folder", () => {
    const x = extract(
      ".kiro/specs/user-auth/requirements.md",
      "spec",
      "# Requirements\n\n### Requirement 1\n\n#### Acceptance Criteria\n\n1. WHEN a user signs in THEN the system SHALL create a session\n",
    );
    expect(x.candidates[0]).toMatchObject({
      type: "feature",
      name: "User auth",
      confidence: 0.9,
      group: ".kiro/specs/user-auth",
    });
    expect(x.candidates[1]?.type).toBe("requirement");
  });
});

describe("extractDoc: vision docs", () => {
  it("reads a pitch's sections as the why, not as features", () => {
    const x = extract(
      "docs/vision.md",
      "spec",
      `# Vision

## One-liner

A map of your docs.

## The problem

Docs drift from the code.

## Who it is for

Teams with many Markdown files.

## Core principles (for now)

- Read only.
`,
    );
    expect(summary(x)).toEqual([]);
  });

  it("still finds a feature section next to pitch sections", () => {
    const x = extract(
      "docs/spec.md",
      "spec",
      `# Product

## The problem

Docs drift.

## Sign-in

- [ ] Users can sign in with email
`,
    );
    expect(summary(x).filter((s) => s.startsWith("feature"))).toEqual([
      "feature: Sign-in (unknown)",
    ]);
  });
});

describe("extractDoc: architecture", () => {
  const arch = `# Architecture

\`\`\`mermaid
flowchart LR
  web[Web app] --> api[API server]
  api --> db[(Postgres)]
\`\`\`

## Overview

Text.

## Components

### 1. Web app

React.

### API server (Fastify)

- Handles auth.
`;

  it("reads components from a components section and from diagrams", () => {
    const x = extract("docs/architecture.md", "architecture", arch);
    expect(summary(x)).toEqual([
      "component: Web app (unknown)",
      "component: API server (unknown)",
      "component: Web app (unknown)",
      "component: API server (unknown)",
      "component: Postgres (unknown)",
    ]);
    expect(x.candidates[4]!.aliases).toEqual(["db"]);
    expect(x.candidates[1]!.items.map((i) => i.text)).toEqual(["Handles auth."]);
    expect(x.edges.map((e) => [e.type, e.evidence])).toEqual([
      ["depends_on", "diagram arrow"],
      ["depends_on", "diagram arrow"],
    ]);
  });
});

describe("extractDoc: design systems", () => {
  it("reads ui components with their bullet points", () => {
    const x = extract(
      "ds.md",
      "design-system",
      "# DS\n\n## Tokens\n\n- x\n\n## Components\n\n### Login form\n\n- Email field\n- Sign in button\n",
    );
    expect(summary(x)).toEqual(["ui-component: Login form (unknown)"]);
    expect(x.candidates[0]!.items.map((i) => i.text)).toEqual(["Email field", "Sign in button"]);
  });
});

describe("extractDoc: roadmaps", () => {
  it("reads milestones in order with their tasks and exit criteria", () => {
    const x = extract(
      "roadmap.md",
      "roadmap",
      "# Roadmap\n\n## Phase 1: alpha\n\n- [x] Login\n- [ ] Reset\n\n**Exit:** people can sign in.\n\n## Ideas\n\n- [ ] Dark mode\n\n## Background\n\n- [ ] Not a milestone\n",
    );
    expect(summary(x)).toEqual([
      "milestone: Phase 1: alpha (unknown)",
      "task: Login <- Phase 1: alpha (done)",
      "task: Reset <- Phase 1: alpha (open)",
      "milestone: Ideas (unknown)",
      "task: Dark mode <- Ideas (open)",
      "task: Not a milestone (open)",
    ]);
    expect(x.candidates[0]!.attrs).toEqual({ order: "0", exit: "people can sign in." });
    expect(x.candidates[1]!.parentRelation).toBe("scheduled_in");
  });

  it("doesn't take a spec's workflow or contracts sections for features", () => {
    const x = extract(
      "SPEC.md",
      "spec",
      "# MVP\n\n## Workflow\n\n- Data goes to search.\n\n## Shared contracts\n\nA hit has an id.\n",
    );
    const features = summary(x).filter((l) => l.startsWith("feature"));
    expect(features).not.toContain("feature: Workflow (unknown)");
    expect(features).not.toContain("feature: Shared contracts (unknown)");
  });

  it("needs a plan's milestone to list its work", () => {
    const prose = extract(
      "proposal.md",
      "plan",
      "# Proposal\n\n## Stage 3: video localization\n\nNo contract is needed today.\n",
    );
    expect(summary(prose)).toEqual([]);
    const listed = extract("plan.md", "plan", "# Plan\n\n## Phase 1\n\n- [ ] Ship it\n");
    expect(summary(listed)).toEqual([
      "milestone: Phase 1 (unknown)",
      "task: Ship it <- Phase 1 (open)",
    ]);
  });

  it("doesn't take a page's next steps for a milestone, but keeps Now, Next and Later", () => {
    const page = extract(
      "the-timeline.md",
      "roadmap",
      "# How the timeline works\n\n## Next steps\n\n- Record something that happened.\n- Link two people.\n",
    );
    expect(summary(page)).toEqual([]);
    const plan = extract(
      "roadmap.md",
      "roadmap",
      "# Roadmap\n\n## Next\n\n- Search\n\n## Later\n\n- Teams\n",
    );
    expect(summary(plan)).toEqual([
      "milestone: Next (unknown)",
      "task: Search <- Next (unknown)",
      "milestone: Later (unknown)",
      "task: Teams <- Later (unknown)",
    ]);
  });
});

describe("extractDoc: progress and changelogs", () => {
  it("reads dated entries with their bullet points", () => {
    const x = extract(
      "progress.md",
      "progress",
      "# Progress\n\n## 2026-11-20\n\n- Finished sessions\n- Started reset\n\n## 2026-11-10\n\nLogin done.\n",
    );
    expect(x.candidates.map((c) => [c.type, c.attrs.date, c.items.map((i) => i.text)])).toEqual([
      ["event", "2026-11-20", ["Finished sessions", "Started reset"]],
      ["event", "2026-11-10", ["Login done."]],
    ]);
  });

  it("reads versions from changelogs", () => {
    const x = extract(
      "CHANGELOG.md",
      "changelog",
      "# Changelog\n\n## [1.2.0] - 2026-01-02\n\n### Added\n\n- Search\n",
    );
    expect(x.candidates[0]).toMatchObject({
      type: "event",
      attrs: { date: "2026-01-02", version: "1.2.0" },
      items: [expect.objectContaining({ text: "Search" })],
    });
  });
});

describe("extractDoc: decisions", () => {
  it("reads a single ADR with status and date", () => {
    const x = extract(
      "docs/adr/0003-use-queues.md",
      "adr",
      "# ADR 0003: Use queues\n\n## Status\n\nAccepted.\n\n## Context\n\nx\n",
    );
    expect(x.candidates).toHaveLength(1);
    expect(x.candidates[0]).toMatchObject({
      type: "decision",
      name: "Use queues",
      aliases: ["0003", "ADR 0003", "ADR 0003: Use queues"],
      attrs: { number: "0003", status: "accepted" },
    });
    expect(x.docEntity).toBe(x.candidates[0]!.key);
  });

  it("reads the first entry of a new decision log", () => {
    const x = extract(
      "docs/decisions.md",
      "adr",
      "# Decisions\n\n## 001: Use SQLite\n\n- status: accepted\n",
    );
    expect(summary(x)).toEqual(["decision: Use SQLite (unknown)"]);
  });

  it("reads each entry of a decision log", () => {
    const x = extract(
      "decisions.md",
      "adr",
      "# Decisions\n\n## 001: markdown first\n\n- status: accepted\n- date: 2026-12-03\n\n## 002: cite sources\n\n- status: proposed\n",
    );
    expect(x.candidates.map((c) => [c.name, c.attrs.status, c.attrs.date])).toEqual([
      ["markdown first", "accepted", "2026-12-03"],
      ["cite sources", "proposed", undefined],
    ]);
  });
});

describe("extractDoc: other docs", () => {
  it("keeps loose checkboxes as tasks, with their section as context", () => {
    const x = extract(
      "README.md",
      "readme",
      "# App\n\n## Todo\n\n- [ ] Write docs\n- not a task\n",
    );
    expect(summary(x)).toEqual(["task: Write docs (open)"]);
    expect(x.candidates[0]!.context).toBe("Todo");
  });
});

describe("design tokens", () => {
  const table = (header: string[], rows: string[][], startLine = 5): DocTable => ({
    header,
    rows,
    sectionId: null,
    anchor: { path: "ds.md", startLine, endLine: startLine + rows.length + 1 },
  });

  it("reads token tables with each row's own line", () => {
    const tokens = tokensIn([
      table(
        ["Token", "Value"],
        [
          ["color.primary", "#2f5bea"],
          ["`radius.default`", "`8px`"],
        ],
      ),
    ]);
    expect(tokens).toEqual([
      {
        name: "color.primary",
        value: "#2f5bea",
        anchor: expect.objectContaining({ startLine: 7 }),
      },
      { name: "radius.default", value: "8px", anchor: expect.objectContaining({ startLine: 8 }) },
    ]);
  });

  it("recognizes token-like keys without a token header", () => {
    expect(tokensIn([table(["", ""], [["--color-bg", "#fff"]])])).toHaveLength(1);
  });

  it("ignores ordinary tables", () => {
    expect(tokensIn([table(["Rule", "Value"], [["Session expiry", "24 hours"]])])).toEqual([]);
  });

  it("falls back to the table's lines when rows span several lines", () => {
    const t = {
      ...table(["Token", "Value"], [["a.b", "1"]]),
      anchor: { path: "ds.md", startLine: 5, endLine: 12 },
    };
    expect(rowAnchor(t, 0)).toEqual(t.anchor);
  });
});

describe("extractDoc: UI described in specs", () => {
  const spec = `# Spec

## Authentication

### Requirements

- [ ] Users can sign in

### Sign-in screen

The first screen people see.

- Heading: "Welcome back"
- Email field
- Primary button: "Sign in"
`;

  it("turns a UI-named section of a feature into a UI component the feature is designed in", () => {
    const x = extract("spec.md", "spec", spec);
    const ui = x.candidates.find((c) => c.type === "ui-component")!;
    expect(ui).toMatchObject({
      name: "Sign-in screen",
      attrs: { description: "The first screen people see." },
      evidence: "UI section of a spec",
    });
    expect(ui.items.map((i) => i.text)).toEqual([
      'Heading: "Welcome back"',
      "Email field",
      'Primary button: "Sign in"',
    ]);
    const feature = x.candidates.find((c) => c.type === "feature")!;
    expect(x.edges).toContainEqual(
      expect.objectContaining({ from: feature.key, to: ui.key, type: "designed_in" }),
    );
  });

  it("ignores UI-named sections without bullets", () => {
    const x = extract("spec.md", "spec", "# Spec\n\n## Billing\n\n### Checkout page\n\nTBD.\n");
    expect(x.candidates.some((c) => c.type === "ui-component")).toBe(false);
  });
});

describe("extractDoc: user stories are not UI", () => {
  it("skips long or story headings that happen to end in a UI word", () => {
    const x = extract(
      "spec.md",
      "spec",
      "# Spec\n\n## Groups\n\n### Requirements\n\n- [ ] Users can group contacts\n\n### User Story 2 - See somebody's groups on their page (Priority: P1)\n\n- Given a contact, then the page lists groups\n",
    );
    expect(x.candidates.some((c) => c.type === "ui-component")).toBe(false);
  });
});

describe("extractDoc: one entry per file", () => {
  it("reads a changelog entry file as one dated entry", () => {
    const x = extract(
      "changelog/2026-11-18-01M7-possession-status-form.md",
      "changelog",
      "---\ntitle: The status of a possession can be changed on its form\npublished_at: 2026-11-18T13:13:14Z\n---\nIts form now has a status field.\n",
    );
    expect(x.candidates).toHaveLength(1);
    expect(x.candidates[0]).toMatchObject({
      type: "event",
      name: "The status of a possession can be changed on its form",
      attrs: { date: "2026-11-18" },
    });
    expect(x.candidates[0]!.items.map((i) => i.text)).toEqual(["Its form now has a status field."]);
  });

  it("takes the date from the file name when there is no front matter", () => {
    const x = extract("progress/2026-12-01-sync.md", "progress", "# Sync\n\n- Shipped exports\n");
    expect(x.candidates[0]?.attrs.date).toBe("2026-12-01");
  });
});
