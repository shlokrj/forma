import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { DocKind } from "../classify/classify.js";
import { parseMarkdown } from "../parse/markdown.js";
import { scan } from "../scan.js";
import { buildProjectModel } from "./resolve.js";
import type { ProjectModel } from "./types.js";

const doc = (p: string, kind: DocKind, content: string) => ({
  ...parseMarkdown(p, content),
  classification: { kind },
});

const find = (m: ProjectModel, id: string) => m.entities.find((e) => e.id === id);
const rels = (m: ProjectModel, type?: string) =>
  m.relations
    .filter((r) => !type || r.type === type)
    .map((r) => `${r.source} ${r.type} ${r.target}`)
    .sort();

describe("buildProjectModel: merging", () => {
  it("merges the same feature named in several specs, keeping every source", () => {
    const m = buildProjectModel([
      doc("a.md", "spec", "# A\n\n## Authentication\n\n- [x] Sign in\n"),
      doc("b.md", "spec", "# B\n\n## User authentication\n\n- [ ] Sign out\n"),
    ]);
    const features = m.entities.filter((e) => e.type === "feature");
    expect(features).toHaveLength(1);
    expect(features[0]).toMatchObject({
      id: "feature:authentication",
      name: "Authentication",
      aliases: ["User authentication"],
      confidence: 0.96,
      progress: { done: 1, total: 2 },
      status: "in-progress",
    });
    expect(features[0]!.sources.map((s) => s.anchor.path)).toEqual(["a.md", "b.md"]);
  });

  it("does not merge two sections of the same doc", () => {
    const m = buildProjectModel([
      doc("a.md", "spec", "# A\n\n## Search\n\n- [ ] x\n\n## Search\n\n- [ ] y\n"),
    ]);
    expect(m.entities.filter((e) => e.type === "feature").map((e) => e.id)).toEqual([
      "feature:search",
      "feature:search-2",
    ]);
  });

  it("merges diagram boxes with component sections through mermaid ids", () => {
    const m = buildProjectModel([
      doc(
        "arch.md",
        "architecture",
        "# Arch\n\n```mermaid\nflowchart LR\n  api[API] --> db[(Postgres)]\n```\n\n## Components\n\n### API\n\n### Database\n",
      ),
    ]);
    expect(m.entities.map((e) => [e.id, e.aliases])).toEqual([
      ["component:api", []],
      ["component:database", ["Postgres", "db"]],
    ]);
    expect(rels(m)).toEqual(["component:api depends_on component:database"]);
  });
});

describe("buildProjectModel: relations", () => {
  const m = buildProjectModel([
    doc(
      "docs/spec.md",
      "spec",
      "# Spec\n\n## Login\n\nUses the [form](design.md#login-form) and [queue](arch.md#job-queue).\n\n- [x] Users can sign in\n- [ ] Users can reset a forgotten password\n",
    ),
    doc(
      "docs/design.md",
      "design-system",
      "# DS\n\n## Components\n\n### Login form\n\n- Email field\n",
    ),
    doc(
      "docs/arch.md",
      "architecture",
      "# Arch\n\n## Components\n\n### Job queue\n\nSee [ADR 1](adr/0001-queues.md).\n",
    ),
    doc("docs/adr/0001-queues.md", "adr", "# ADR 0001: Use queues\n\n## Status\n\nAccepted\n"),
    doc(
      "docs/roadmap.md",
      "roadmap",
      "# Roadmap\n\n## v1\n\n- [x] Login page\n- [ ] Password reset\n\n## v2\n\n- [ ] Something else\n",
    ),
    doc("docs/progress.md", "progress", "# Progress\n\n## 2026-01-02\n\n- Fixed the job queue\n"),
  ]);

  it("links sections through explicit links, typed by what they connect", () => {
    expect(rels(m, "designed_in")).toEqual(["feature:login designed_in ui-component:login-form"]);
    expect(rels(m, "depends_on")).toEqual(["feature:login depends_on component:job-queue"]);
    expect(rels(m, "decided_by")).toEqual(["component:job-queue decided_by decision:use-queues"]);
  });

  it("relates roadmap tasks to features and requirements by name", () => {
    expect(rels(m, "tracks")).toEqual([
      "task:login-page tracks feature:login",
      "task:password-reset tracks requirement:users-can-reset-a-forgotten-password",
    ]);
    expect(rels(m, "scheduled_in")).toHaveLength(3);
  });

  it("relates progress entries to what they mention", () => {
    expect(rels(m, "mentions")).toEqual(["event:2026-01-02 mentions component:job-queue"]);
  });

  it("rolls up milestone and feature status", () => {
    expect(find(m, "milestone:v1")).toMatchObject({
      status: "in-progress",
      progress: { done: 1, total: 2 },
    });
    expect(find(m, "milestone:v2")).toMatchObject({
      status: "planned",
      progress: { done: 0, total: 1 },
    });
    expect(find(m, "feature:login")).toMatchObject({
      status: "in-progress",
      progress: { done: 1, total: 2 },
    });
  });

  it("keeps a source and evidence on every relation", () => {
    for (const r of m.relations) {
      expect(r.sources.length).toBeGreaterThan(0);
      expect(r.sources[0]!.evidence).toBeTruthy();
      expect(r.confidence).toBeGreaterThan(0);
    }
  });

  it("orders entities by type", () => {
    const types = m.entities.map((e) => e.type);
    expect(types.indexOf("feature")).toBeLessThan(types.indexOf("component"));
    expect(types.indexOf("milestone")).toBeLessThan(types.indexOf("event"));
  });
});

describe("buildProjectModel: corroboration", () => {
  it("raises confidence of a feature other docs point at", () => {
    const lone = buildProjectModel([doc("s.md", "spec", "# S\n\n## Search\n\nText.\n")]);
    expect(find(lone, "feature:search")?.confidence).toBe(0.5);
    const backed = buildProjectModel([
      doc("s.md", "spec", "# S\n\n## Search\n\nText.\n"),
      doc("r.md", "roadmap", "# R\n\n## v1\n\n- [ ] Search\n"),
    ]);
    expect(find(backed, "feature:search")?.confidence).toBe(0.65);
    expect(find(backed, "feature:search")?.status).toBe("planned");
  });
});

describe("buildProjectModel on the medium fixture", () => {
  it("answers: what do the docs say about authentication?", async () => {
    const root = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../test/fixtures/medium",
    );
    const { docs } = await scan(root);
    const m = buildProjectModel(docs);
    const auth = find(m, "feature:authentication")!;
    expect(auth).toMatchObject({ status: "in-progress", progress: { done: 3, total: 5 } });
    expect(auth.facts.map((f) => `${f.key}=${f.value}`)).toContain("Session expiry=24 hours");

    const about = m.relations
      .filter((r) => r.source === auth.id || r.target === auth.id)
      .map((r) => `${r.type}:${r.source === auth.id ? r.target : r.source}`)
      .sort();
    expect(about).toEqual([
      // architecture.md: "API server … Handles auth and tasks."
      "depends_on:component:api-server",
      "designed_in:ui-component:login-form",
      "part_of:requirement:passwords-are-hashed-with-argon2",
      "part_of:requirement:rate-limit-failed-sign-in-attempts",
      "part_of:requirement:sessions-are-stored-server-side",
      "part_of:requirement:users-can-reset-a-forgotten-password",
      "part_of:requirement:users-can-sign-in-with-email-and-password",
      "tracks:task:authentication-sign-in-sessions",
    ]);

    const db = find(m, "component:database")!;
    expect(db.aliases).toEqual(expect.arrayContaining(["Postgres"]));
    expect(rels(m, "decided_by")).toEqual(["component:database decided_by decision:use-postgres"]);
  });
});

describe("buildProjectModel: feature folders", () => {
  const spec = `# Feature Specification: Groups

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create a group (Priority: P1)

1. **Given** a vault, **When** the user creates a group, **Then** it exists.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST let users create groups.
- **FR-002**: System MUST refuse contacts of another vault.
`;
  const tasks = `# Tasks: Groups

## Phase 1: Setup

- [X] T001 Create the groups flag
- [X] T002 Add the user actions

## Phase 2: User Story 1

- [ ] T003 Create groups from the vault page
`;
  const m = buildProjectModel([
    doc("specs/085-groups/spec.md", "spec", spec),
    doc("specs/085-groups/tasks.md", "roadmap", tasks),
    doc(
      "specs/085-groups/research.md",
      "spec",
      "# Research: Groups\n\n## Decision\n\nUse a pivot table.\n",
    ),
    doc(
      "specs/086-tags/spec.md",
      "spec",
      "# Feature Specification: Tags\n\n## User Scenarios & Testing *(mandatory)*\n\n- Users tag contacts\n",
    ),
    doc(
      ".specify/templates/spec-template.md",
      "spec",
      "# Feature Specification: [FEATURE NAME]\n\n- **FR-001**: System MUST [x]\n",
    ),
  ]);

  it("makes one feature per folder, named from its spec", () => {
    const features = m.entities.filter((e) => e.type === "feature");
    expect(features.map((f) => f.name)).toEqual(["Groups", "Tags"]);
    const groups = features[0]!;
    expect(new Set(groups.sources.map((s) => s.anchor.path))).toEqual(
      new Set([
        "specs/085-groups/spec.md",
        "specs/085-groups/tasks.md",
        "specs/085-groups/research.md",
      ]),
    );
  });

  it("reads its requirements, and its tasks without inventing milestones", () => {
    const groups = m.entities.find((e) => e.name === "Groups")!;
    expect(rels(m, "part_of").filter((r) => r.endsWith(groups.id))).toHaveLength(2);
    const tasksOf = m.relations.filter((r) => r.type === "tracks" && r.target === groups.id);
    expect(tasksOf).toHaveLength(3);
    expect(m.entities.some((e) => e.type === "milestone")).toBe(false);
    const t3 = m.entities.find((e) => e.name.startsWith("T003"))!;
    expect(t3.attrs.phase).toBe("Phase 2: User Story 1");
  });

  it("measures progress by tasks when requirements are not ticked off", () => {
    const groups = m.entities.find((e) => e.name === "Groups")!;
    expect(groups.progress).toEqual({ done: 2, total: 3, of: "tasks" });
    expect(groups.status).toBe("in-progress");
  });

  it("ignores templates", () => {
    expect(m.entities.some((e) => e.sources.some((s) => s.anchor.path.includes("template")))).toBe(
      false,
    );
  });
});

describe("buildProjectModel: separate feature folders", () => {
  it("keeps two folders apart even when their names are alike, and still joins a roadmap item", () => {
    const m = buildProjectModel([
      doc(
        "specs/085-groups/spec.md",
        "spec",
        "# Feature Specification: Groups\n\n- System MUST store groups\n",
      ),
      doc(
        "specs/109-group-page/spec.md",
        "spec",
        "# Feature Specification: Group page\n\n- System MUST show a group\n",
      ),
      doc(
        "specs/110-group/spec.md",
        "spec",
        "# Feature Specification: Group\n\n- System MUST work\n",
      ),
      doc("docs/roadmap.md", "roadmap", "# Roadmap\n\n## v1\n\n- [ ] Groups\n"),
    ]);
    const features = m.entities.filter((e) => e.type === "feature").map((f) => f.name);
    expect(features.sort()).toEqual(["Group", "Group page", "Groups"]);
  });
});

describe("buildProjectModel: folder tasks", () => {
  it("does not attach one folder's tasks to another feature by name", () => {
    const m = buildProjectModel([
      doc(
        "specs/085-groups/spec.md",
        "spec",
        "# Feature Specification: Groups\n\n- System MUST store groups\n",
      ),
      doc(
        "specs/001-admin/spec.md",
        "spec",
        "# Feature Specification: Admin\n\n- System MUST work\n",
      ),
      doc(
        "specs/001-admin/tasks.md",
        "plan",
        "# Tasks: Admin\n\n- [ ] T014 Open the admin route group\n",
      ),
    ]);
    const tracked = m.relations.filter((r) => r.type === "tracks").map((r) => r.target);
    expect(tracked).toEqual(["feature:admin"]);
  });
});

describe("buildProjectModel: loose checklists", () => {
  it("does not attach checklist items in other docs to features by a shared word", () => {
    const m = buildProjectModel([
      doc(
        "specs/085-groups/spec.md",
        "spec",
        "# Feature Specification: Groups\n\n- System MUST store groups\n",
      ),
      doc(
        ".claude/skills/testing/review.md",
        "agent-instructions",
        "# Review\n\n- [ ] Each group of assertions stays on one subject\n",
      ),
    ]);
    expect(m.relations.filter((r) => r.type === "tracks")).toEqual([]);
  });
});

describe("buildProjectModel: template headings", () => {
  const model = (name: string) =>
    `# ${name}\n\n## Not done yet\n\n- [ ] Export ${name.toLowerCase()}s\n\n## Decisions taken while building it\n\nNone.\n`;

  it("turns docs written from one template into one feature each, named by title", () => {
    const m = buildProjectModel(
      ["Account", "User", "Vault", "Group"].map((n) =>
        doc(`spec/models/${n.toLowerCase()}.md`, "spec", model(n)),
      ),
    );
    const features = m.entities.filter((e) => e.type === "feature").map((f) => f.name);
    expect(features.sort()).toEqual(["Account", "Group", "User", "Vault"]);
    const vault = m.entities.find((e) => e.name === "Vault")!;
    expect(m.relations.filter((r) => r.type === "part_of" && r.target === vault.id)).toHaveLength(
      1,
    );
  });

  it("leaves headings that only a few docs share alone", () => {
    const m = buildProjectModel(
      ["Account", "User"].map((n) => doc(`spec/models/${n.toLowerCase()}.md`, "spec", model(n))),
    );
    expect(m.entities.some((e) => e.name === "Not done yet")).toBe(true);
  });
});
