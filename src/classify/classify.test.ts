import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../parse/markdown.js";
import { classifyDoc, type DocKind } from "./classify.js";

const classify = (path: string, content: string) =>
  classifyDoc(parseMarkdown(path, content), content);

describe("classifyDoc", () => {
  it.each<[string, string, DocKind]>([
    ["AGENTS.md", "# Rules\n", "agent-instructions"],
    ["CLAUDE.md", "# Project\n", "agent-instructions"],
    [".github/copilot-instructions.md", "Use tabs.\n", "agent-instructions"],
    [".github/instructions/api.instructions.md", "Be terse.\n", "agent-instructions"],
    [".cursor/rules/style.mdc", "Prefer const.\n", "agent-instructions"],
    [".claude/skills/deploy/SKILL.md", "# Deploy\n", "agent-instructions"],
    ["README.md", "# Thing\n", "readme"],
    ["docs/CHANGELOG.md", "# Changelog\n", "changelog"],
    ["CONTRIBUTING.md", "# Contributing\n", "guide"],
    ["docs/roadmap.md", "# Roadmap\n", "roadmap"],
    ["docs/design-system.md", "# DS\n", "design-system"],
    ["docs/architecture.md", "# Arch\n", "architecture"],
    ["docs/product-spec.md", "# Spec\n", "spec"],
    ["docs/implementation-plan.md", "# Plan\n", "plan"],
    ["docs/progress.md", "# Progress\n", "progress"],
    [".kiro/specs/auth/requirements.md", "# Requirements\n", "spec"],
    [".kiro/specs/auth/design.md", "# Design\n", "architecture"],
    [".kiro/specs/auth/tasks.md", "# Tasks\n", "plan"],
    ["docs/adr/0007-queues.md", "# Use queues\n", "adr"],
  ])("%s -> %s (from path)", (path, content, kind) => {
    expect(classify(path, content).kind).toBe(kind);
  });

  it("recognises an ADR from its headings alone", () => {
    const r = classify(
      "docs/notes.md",
      "# Use Postgres\n\n## Status\n\nAccepted\n\n## Context\n\nx\n\n## Decision\n\ny\n\n## Consequences\n\nz\n",
    );
    expect(r.kind).toBe("adr");
    expect(r.reasons.join(" ")).toMatch(/ADR headings/);
  });

  it("recognises a roadmap from milestone headings and tasks", () => {
    const r = classify(
      "docs/next.md",
      "# Where we're going\n\n## Phase 1\n\n- [ ] a\n- [ ] b\n\n## Phase 2\n\n- [ ] c\n\n## Phase 3\n",
    );
    expect(r.kind).toBe("roadmap");
  });

  it("recognises a progress log from dated headings", () => {
    const r = classify("notes.md", "# Log\n\n## 2026-11-20\n\nx\n\n## 2026-11-10\n\ny\n");
    expect(r.kind).toBe("progress");
  });

  it("recognises a design system from tokens and colors", () => {
    const content =
      "# UI\n\n## Colors\n\n- primary #2f5bea\n- danger #e5484d\n- ok #30a46c\n\n## Typography\n\nInter\n";
    expect(classify("ui.md", content).kind).toBe("design-system");
  });

  it("recognises a spec from requirement headings", () => {
    const r = classify(
      "auth.md",
      "# Auth\n\n## Goals\n\nx\n\n## Requirements\n\n- must\n\n## Acceptance criteria\n\n- ok\n",
    );
    expect(r.kind).toBe("spec");
  });

  it("recognises a changelog from version headings", () => {
    const r = classify(
      "notes.md",
      "# Notes\n\n## [Unreleased]\n\n## [1.2.0] - 2026-01-01\n\n### Added\n\n## [1.1.0] - 2025-12-01\n\n### Fixed\n",
    );
    expect(r.kind).toBe("changelog");
  });

  it("lets front matter override everything", () => {
    expect(classify("README.md", "---\nkind: roadmap\n---\n# x\n")).toEqual({
      kind: "roadmap",
      confidence: 1,
      reasons: ["front matter kind: roadmap"],
    });
    expect(classify("a.md", "---\nforma:\n  kind: adr\n---\n").kind).toBe("adr");
    // Unknown values are ignored.
    expect(classify("README.md", "---\ntype: blogpost\n---\n# x\n").kind).toBe("readme");
  });

  it("falls back to other with no signals", () => {
    expect(classify("misc.md", "just text\n")).toEqual({
      kind: "other",
      confidence: 0,
      reasons: ["no signals"],
    });
  });

  it("explains its result and keeps confidence in range", () => {
    const r = classify(
      "docs/roadmap.md",
      "# Roadmap\n\n## v1\n\n- [ ] a\n\n## v2\n\n- [ ] b\n- [ ] c\n",
    );
    expect(r.kind).toBe("roadmap");
    expect(r.confidence).toBeGreaterThan(0.5);
    expect(r.confidence).toBeLessThanOrEqual(1);
    expect(r.reasons[0]).toMatch(/roadmap/);
  });
});

describe("spec folders and tooling", () => {
  it("classes spec-kit files by their role in the feature folder", () => {
    expect(
      classify("specs/085-groups/tasks.md", "# Tasks: Groups\n\n## Phase 1\n\n- [ ] T001\n").kind,
    ).toBe("plan");
    expect(classify("specs/085-groups/spec.md", "# Feature Specification: Groups\n").kind).toBe(
      "spec",
    );
  });

  it("classes spec-kit tooling as agent instructions", () => {
    expect(
      classify(".specify/extensions/bug/commands/fix.md", "# User Input\n\nFix it.\n").kind,
    ).toBe("agent-instructions");
  });
});

describe("numbered docs", () => {
  it("does not take numbered model docs for ADRs", () => {
    const md = "# 032. Group\n\n## What it is\n\nA set of contacts.\n\n## Fields\n\n- name\n";
    expect(classify("spec/models/032-group.md", md).kind).not.toBe("adr");
  });

  it("still takes numbered docs with ADR content for ADRs", () => {
    const md = "# 004. Use pnpm\n\n## Context\n\nnpm broke.\n\n## Decision\n\nUse pnpm.\n";
    expect(classify("docs/004-use-pnpm.md", md).kind).toBe("adr");
  });
});

describe("tooling and status suffixes", () => {
  it("classes anything under .specify/ as tooling, even a changelog", () => {
    expect(
      classify(
        ".specify/extensions/archive/CHANGELOG.md",
        "# Changelog\n\n## [1.0.0] - 2026-03-14\n\n- First\n",
      ).kind,
    ).toBe("agent-instructions");
  });

  it("ignores a status at the end of a file name", () => {
    expect(
      classify("spec/models/001-account-in-progress.md", "# 001. Account\n\n## Fields\n").kind,
    ).not.toBe("progress");
  });
});
