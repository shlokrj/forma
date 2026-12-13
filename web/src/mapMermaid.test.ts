import { describe, expect, it } from "vitest";
import { architectureGraph } from "./archGraph";
import { codeModel, type CodeMap } from "./codeModel";
import { toMermaid } from "./mapMermaid";
import { indexModel } from "./model";

const map: CodeMap = {
  files: 2,
  lines: 20,
  tests: 0,
  langs: [{ lang: "ts", files: 2, lines: 20 }],
  frameworks: [],
  parts: ["src/api", "src/db.ts"].map((folder) => ({
    id: `code:${folder}`,
    name: folder === "src/api" ? 'The "API"' : "DB",
    folder,
    kind: "module" as const,
    files: [folder],
    lines: 10,
    langs: [],
    key: [],
    routes: 0,
    entries: [],
  })),
  links: [{ from: "code:src/api", to: "code:src/db.ts", count: 1, examples: [] }],
  services: [
    {
      id: "svc:redis",
      name: "Redis",
      kind: "cache",
      users: [{ part: "code:src/db.ts", path: "src/db.ts", line: 1 }],
    },
  ],
};

describe("toMermaid", () => {
  it("draws the map as a flowchart with links to GitHub", () => {
    const text = toMermaid(architectureGraph(indexModel(codeModel(map))), {
      type: "github",
      url: "https://github.com/acme/shop",
      owner: "acme",
      repo: "shop",
      ref: "main",
    });
    expect(text).toContain('n0["The #quot;API#quot;"]:::module');
    expect(text).toContain('n2[("Redis")]:::service');
    expect(text).toContain("n0 --> n1");
    expect(text).toContain('click n0 href "https://github.com/acme/shop/tree/main/src/api" _blank');
    expect(text).toContain(
      'click n1 href "https://github.com/acme/shop/blob/main/src/db.ts" _blank',
    );
    expect(text).toContain("classDef service fill:#D2F4E3,stroke:#1FA86B");
  });
});
