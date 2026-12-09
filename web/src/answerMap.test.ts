import { describe, expect, it } from "vitest";
import type { Answer, AnswerItem, Entity, EntityType, ProjectModel, Relation } from "./api";
import { answerMap, MAP } from "./answerMap";

const entity = (id: string, type: EntityType = "component"): Entity => ({
  id,
  type,
  name: id,
  aliases: [],
  confidence: 1,
  sources: [],
  status: "unknown",
  attrs: {},
  facts: [],
  items: [],
});

const rel = (id: string, source: string, target: string): Relation => ({
  id,
  type: "depends_on",
  source,
  target,
  confidence: 1,
  sources: [],
});

const item = (id: string, depth: number): AnswerItem => ({
  ref: { kind: "entity", id },
  label: id,
  why: "",
  depth,
  cite: [],
});

const impactAnswer = (items: AnswerItem[], relations: string[]): Answer => ({
  query: { kind: "impact", target: { kind: "entity", id: "db" } },
  summary: "",
  focus: [{ kind: "entity", id: "db" }],
  groups: [{ id: "component", title: "Components", items, total: items.length }],
  highlight: { entities: [], relations },
});

describe("answerMap", () => {
  const model: ProjectModel = {
    entities: ["db", "api", "web", "auth"].map((id) => entity(id)),
    relations: [rel("r1", "api", "db"), rel("r2", "web", "api"), rel("r3", "auth", "api")],
    tokens: [],
  };

  it("lays what changed on the left and what it reaches in columns by steps", () => {
    const map = answerMap(
      model,
      impactAnswer([item("api", 1), item("web", 2), item("auth", 2)], ["r1", "r2", "r3"]),
    )!;
    const col = (id: string) => map.nodes.find((n) => n.id === id)!.col;
    expect([col("db"), col("api"), col("web"), col("auth")]).toEqual([0, 1, 2, 2]);
    expect(map.edges.map((e) => `${e.from.id}>${e.to.id}`).sort()).toEqual([
      "api>auth",
      "api>web",
      "db>api",
    ]);
    expect(map.width).toBe(3 * MAP.colW + 2 * MAP.gapX);
    // Shorter columns are centred on the tallest.
    expect(map.nodes.find((n) => n.id === "db")!.y).toBe(MAP.rowH / 2);
  });

  it("cuts long columns and says how many more there are", () => {
    const many = Array.from({ length: 12 }, (_, i) => `c${String(i).padStart(2, "0")}`);
    const big: ProjectModel = {
      ...model,
      entities: [entity("db"), ...many.map((id) => entity(id))],
    };
    const map = answerMap(
      big,
      impactAnswer(
        many.map((id) => item(id, 1)),
        [],
      ),
      7,
    )!;
    expect(map.nodes.filter((n) => n.col === 1)).toHaveLength(7);
    expect(map.more).toEqual([expect.objectContaining({ col: 1, count: 5 })]);
  });

  it("starts from a changed file, joined to the statements matched to it", () => {
    const answer: Answer = {
      ...impactAnswer([item("api", 0), item("web", 1)], ["r2"]),
      query: { kind: "impact", target: { kind: "code", path: "src/api.ts" } },
    };
    const map = answerMap(model, answer)!;
    expect(map.nodes.map((n) => [n.id, n.col])).toEqual([
      ["file:src/api.ts", 0],
      ["api", 1],
      ["web", 2],
    ]);
    expect(map.edges.map((e) => `${e.from.id}>${e.to.id}`)).toContain("file:src/api.ts>api");
  });

  it("draws nothing for other answers or an impact that reaches nothing", () => {
    expect(answerMap(model, { ...impactAnswer([], []), query: { kind: "gaps" } })).toBeNull();
    expect(answerMap(model, impactAnswer([], []))).toBeNull();
  });
});
