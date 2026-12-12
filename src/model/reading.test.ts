import { describe, expect, it } from "vitest";
import type { DocKind } from "../classify/classify.js";
import { parseMarkdown } from "../parse/markdown.js";
import { checkReading } from "../reader/prompt.js";
import type { DocReading } from "../reader/types.js";
import { buildProjectModel } from "./resolve.js";

const doc = (path: string, kind: DocKind, content: string) => ({
  ...parseMarkdown(path, content),
  classification: { kind },
  content,
});

/** Free-form notes the rules find nothing in but checkboxes. */
const notes = [
  "# Notes from the kickoff", // 1
  "", // 2
  "We want people to keep a shared grocery list. The big pieces:", // 3
  "", // 4
  "- **Shared lists**: everyone in a household sees the same list", // 5
  "  - [x] invite by link", // 6
  "  - [ ] see who added what", // 7
  "- **Barcode scanning** lets you add items with the camera", // 8
  "", // 9
  "The phone app talks to a small API server.", // 10
  "", // 11
  "## Beta", // 12
  "", // 13
  "- [ ] push notifications", // 14
].join("\n");

const stack = [
  "# Architecture",
  "",
  "## Components",
  "",
  "### Postgres",
  "",
  "Keeps every list and who changed it.",
].join("\n");

const reading = (items: unknown[]): DocReading => ({
  ...checkReading({ kind: "spec", items }, parseMarkdown("notes.md", notes), notes),
  model: "test-model",
});

describe("a model's reading", () => {
  const read = reading([
    { type: "feature", name: "Shared lists", line: 5, summary: "One list per household." },
    { type: "feature", name: "Barcode scanning", line: 8 },
    { type: "component", name: "Phone app", line: 10, uses: ["API server"] },
    { type: "component", name: "API server", line: 10, uses: ["Postgres"] },
    { type: "milestone", name: "Beta", line: 12, status: "planned" },
  ]);
  const docs = [doc("notes.md", "other", notes), doc("stack.md", "architecture", stack)];

  it("finds what rules miss in free-form docs, at the lines that name it", () => {
    const rules = buildProjectModel(docs);
    expect(rules.entities.filter((e) => e.type === "feature")).toEqual([]);

    const model = buildProjectModel(docs, new Map([["notes.md", read]]));
    const lists = model.entities.find((e) => e.name === "Shared lists")!;
    expect(lists.type).toBe("feature");
    expect(lists.sources[0]!.anchor.startLine).toBe(5);
    expect(lists.sources[0]!.evidence).toBe("read as a feature by test-model");
    expect(lists.attrs.summary).toBe("One list per household.");
    expect(model.entities.find((e) => e.name === "Barcode scanning")?.type).toBe("feature");
  });

  it("keeps requirements, tasks and progress from the doc's own checkboxes", () => {
    const model = buildProjectModel(docs, new Map([["notes.md", read]]));
    const lists = model.entities.find((e) => e.name === "Shared lists")!;
    expect(lists.progress).toEqual({ done: 1, total: 2, of: "requirements" });
    const beta = model.entities.find((e) => e.name === "Beta")!;
    expect(beta.progress).toEqual({ done: 0, total: 1 });
    expect(beta.status).toBe("planned");
  });

  it("relates what the model says depends on what, across docs too", () => {
    const model = buildProjectModel(docs, new Map([["notes.md", read]]));
    const id = (name: string) => model.entities.find((e) => e.name === name)!.id;
    const deps = model.relations
      .filter((r) => r.type === "depends_on")
      .map((r) => `${r.source} -> ${r.target}`);
    expect(deps).toContain(`${id("Phone app")} -> ${id("API server")}`);
    // Postgres is defined in stack.md, not in the notes.
    expect(deps).toContain(`${id("API server")} -> ${id("Postgres")}`);
  });

  it("drops what no line names, and moves a wrong line to the one that does", () => {
    const checked = reading([
      { type: "feature", name: "Barcode scanning", line: 3 },
      { type: "feature", name: "Payments", line: 3 },
      { type: "gizmo", name: "Shared lists", line: 5 },
      { type: "feature", name: "" },
    ]);
    expect(checked.items).toEqual([{ type: "feature", name: "Barcode scanning", line: 8 }]);
  });

  it("keeps a better name for a heading, and the doc's kind", () => {
    const checked = reading([{ type: "milestone", name: "Public launch", line: 12 }]);
    expect(checked.items.map((i) => i.line)).toEqual([12]);
    expect(checked.kind).toBe("spec");
  });
});
