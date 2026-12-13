import { describe, expect, it } from "vitest";
import type { Entity } from "./api";
import { counterparts } from "./counterpart";
import { indexModel } from "./model";

const entity = (
  id: string,
  name: string,
  attrs: Record<string, string> = {},
  items: string[] = [],
): Entity => ({
  id,
  type: "component",
  name,
  aliases: [],
  confidence: 1,
  sources: [],
  status: "unknown",
  attrs,
  facts: [],
  items: items.map((text) => ({ text, anchor: { path: "docs/a.md", startLine: 1, endLine: 1 } })),
});

const docs = indexModel({
  entities: [
    entity("component:ingestion", "Ingestion"),
    entity("component:database", "Database"),
    entity("component:views", "Views", {}, ["Drawn by web/src/components/Map.tsx"]),
  ],
  relations: [],
  tokens: [],
});

const code = (id: string, name: string, folder: string) =>
  entity(id, name, { origin: "code", kind: "module", folder });

describe("counterparts", () => {
  it("matches parts by name, short names and the paths the docs give", () => {
    expect(
      counterparts(code("code:src/ingest", "Ingest", "src/ingest"), docs).map((e) => e.name),
    ).toEqual(["Ingestion"]);
    expect(
      counterparts(code("code:src/db.ts", "DB", "src/db.ts"), docs).map((e) => e.name),
    ).toEqual(["Database"]);
    expect(
      counterparts(code("code:web/src/components", "Components", "web/src/components"), docs).map(
        (e) => e.name,
      ),
    ).toEqual(["Views"]);
    expect(counterparts(code("code:src/tasks", "Tasks", "src/tasks"), docs)).toEqual([]);
  });
});
