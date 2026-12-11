import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import type { ScanPayload } from "./api";
import { searchDocs } from "./docSearch";

let docs: ScanPayload["docs"];

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  docs = (await scan(root)).docs;
});

describe("searching the docs", () => {
  it("puts docs named for the words before docs that only say them", () => {
    const hits = searchDocs(docs, "roadmap");
    expect(hits[0]).toEqual({ path: "docs/roadmap.md", line: null, where: "title" });
    expect(hits.slice(1).every((h) => h.where !== "title")).toBe(true);
  });

  it("opens a doc found inside at the line that has the words", () => {
    const hit = searchDocs(docs, "session storage").find((h) => h.path === "docs/progress.md");
    expect(hit?.where).toBe("text");
    expect(hit?.line).toBe(5);
  });

  it("finds nothing for nothing", () => {
    expect(searchDocs(docs, "  ")).toEqual([]);
  });
});
