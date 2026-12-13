import { describe, expect, it } from "vitest";
import type { ProjectModel } from "./api";
import { codeModel, type CodeMap } from "./codeModel";
import { indexModel } from "./model";
import { onScreen } from "./onScreen";
import { EMPTY_ROUTE } from "./route";

const map: CodeMap = {
  files: 1,
  lines: 14,
  tests: 0,
  langs: [{ lang: "ts", files: 1, lines: 14 }],
  frameworks: [],
  parts: [
    {
      id: "code:src",
      name: "Src",
      title: "Core scanner and CLI",
      folder: "src",
      kind: "cli",
      files: ["src/cli.ts"],
      lines: 14,
      langs: [{ lang: "ts", files: 1 }],
      key: [],
      routes: 0,
      entries: ["src/cli.ts"],
    },
  ],
  links: [],
  services: [],
};
const docs = indexModel({ entities: [], relations: [] } as unknown as ProjectModel);
const code = indexModel(codeModel(map));

describe("onScreen", () => {
  it("names the code part picked up close, and offers to explain it", () => {
    const here = onScreen(
      { ...EMPTY_ROUTE, view: "architecture", from: "code", entity: "code:src" },
      { mode: "close" },
      docs,
      code,
    );
    expect(here.screen).toEqual({
      view: "architecture",
      from: "code",
      mode: "close",
      entity: "code:src",
    });
    expect(here.subject).toBe("Core scanner and CLI");
    expect(here.place).toBe("the architecture, from the code, up close");
    expect(here.suggestions[0]).toBe("Explain Core scanner and CLI in simple terms");
  });

  it("puts an open file first, and sends no entity it can't find", () => {
    const here = onScreen(
      { ...EMPTY_ROUTE, view: "features", entity: "gone", doc: "docs/spec.md", line: 12 },
      {},
      docs,
      code,
    );
    expect(here.screen).toEqual({ view: "features", doc: "docs/spec.md", line: 12 });
    expect(here.subject).toBe("spec.md");
    expect(here.suggestions).toContain("Explain this doc in simple terms");
  });

  it("asks about the project when nothing is picked", () => {
    const here = onScreen({ ...EMPTY_ROUTE }, {}, docs, code);
    expect(here.subject).toBeNull();
    expect(here.suggestions).toEqual([
      "What is this project about?",
      "Where should I start reading?",
    ]);
  });
});
