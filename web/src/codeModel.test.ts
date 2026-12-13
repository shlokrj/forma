import { describe, expect, it } from "vitest";
import { architectureGraph } from "./archGraph";
import { codeModel, codeSummary, stackLine, type CodeMap } from "./codeModel";
import { kindOfEntity } from "./kinds";
import { indexModel } from "./model";
import { architectureTour } from "./tour";

const map: CodeMap = {
  files: 4,
  lines: 68,
  tests: 0,
  langs: [{ lang: "ts", files: 4, lines: 68 }],
  frameworks: ["Fastify"],
  parts: [
    {
      id: "code:src/server.ts",
      name: "Server",
      folder: "src/server.ts",
      kind: "server",
      files: ["src/server.ts"],
      lines: 14,
      langs: [{ lang: "ts", files: 1 }],
      key: [{ path: "src/server.ts", users: 0 }],
      routes: 2,
      entries: ["src/server.ts"],
    },
    {
      id: "code:src/db.ts",
      name: "DB",
      folder: "src/db.ts",
      kind: "data",
      files: ["src/db.ts"],
      lines: 6,
      langs: [{ lang: "ts", files: 1 }],
      key: [{ path: "src/db.ts", users: 1 }],
      routes: 0,
      entries: [],
    },
  ],
  links: [
    {
      from: "code:src/server.ts",
      to: "code:src/db.ts",
      count: 1,
      examples: [{ path: "src/server.ts", line: 2, target: "src/db.ts" }],
    },
  ],
  services: [
    {
      id: "svc:postgres",
      name: "Postgres",
      kind: "database",
      users: [{ part: "code:src/db.ts", path: "src/db.ts", line: 1 }],
      via: "Prisma",
    },
  ],
};

describe("codeModel", () => {
  it("draws parts and services as components, imports as uses", () => {
    const ix = indexModel(codeModel(map));
    const graph = architectureGraph(ix);
    expect(graph.entities.map((e) => e.name)).toEqual(["Server", "DB", "Postgres"]);
    expect(graph.relations.map((r) => `${r.source} → ${r.target}`)).toEqual([
      "code:src/server.ts → code:src/db.ts",
      "code:src/db.ts → svc:postgres",
    ]);
    // Each arrow cites the import line it comes from.
    expect(graph.relations[0]!.sources[0]!.anchor).toMatchObject({
      path: "src/server.ts",
      startLine: 2,
    });
    expect(kindOfEntity(ix.byId.get("code:src/db.ts")!)).toMatchObject({
      key: "data",
      swatch: "lemon",
    });
    expect(codeSummary(ix.byId.get("code:src/server.ts")!)).toBe("1 file, 14 lines");
    expect(codeSummary(ix.byId.get("svc:postgres")!)).toBe("Through Prisma");
    expect(stackLine(map)).toBe("TypeScript");
  });

  it("tours the code in its own words", () => {
    const tour = architectureTour(architectureGraph(indexModel(codeModel(map))), "code");
    expect(tour[0]!.text).toContain("talks to Postgres");
    expect(tour[1]!.text).toBe(
      "Nothing else in the code imports Server, so start here. Server imports DB.",
    );
    expect(tour[2]!.text).toBe("DB uses Postgres.");
  });
});
