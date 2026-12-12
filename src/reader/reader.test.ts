import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ModelError, type ChatOptions } from "../agent/provider.js";
import { classifyDoc } from "../classify/classify.js";
import { parseMarkdown } from "../parse/markdown.js";
import { numberedDoc, parseJson } from "./prompt.js";
import { createReader, worthReading, type ReadableDoc, type ReaderChat } from "./reader.js";

const doc = (p: string, content: string): ReadableDoc => {
  const parsed = parseMarkdown(p, content);
  return { ...parsed, classification: classifyDoc(parsed, content), content };
};

const product = doc(
  "docs/product.md",
  `# Product\n\nA planner for small farms: you map your fields, plan what to plant where and when, and keep a log of every harvest so next year's plan learns from this one.\n\n## Field map\n\nDraw your fields once and see what grows where.\n`,
);
const config = { provider: "groq" as const, label: "Groq", baseUrl: "http://x", model: "m" };
const answer = JSON.stringify({
  kind: "spec",
  items: [{ type: "feature", name: "Field map", line: 5 }],
});

let dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
  dirs = [];
});
const tmp = async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), "forma-reader-"));
  dirs.push(d);
  return d;
};

describe("reader", () => {
  it("reads a doc once, then from the cache on disk", async () => {
    const env = { FORMA_CACHE_DIR: await tmp() };
    let calls = 0;
    const chat: ReaderChat = async () => {
      calls++;
      return { content: answer, toolCalls: [] };
    };
    const first = await createReader({ config, chat, env }).readAll([product], () => {});
    expect(first.get("docs/product.md")?.items).toEqual([
      { type: "feature", name: "Field map", line: 5 },
    ]);
    expect(calls).toBe(1);

    // A new reader (a new run of forma) finds it on disk; a changed doc is read again.
    const again = createReader({ config, chat, env });
    expect(await again.cached(product)).toMatchObject({ model: "m" });
    await again.readAll([product], () => {});
    expect(calls).toBe(1);
    const changed = doc(product.path, product.content + "\nMore.\n");
    await again.readAll([changed], () => {});
    expect(calls).toBe(2);
  });

  it("waits out a rate limit, and asks without JSON mode when a model refuses it", async () => {
    const seen: (ChatOptions | undefined)[] = [];
    const waits: number[] = [];
    let n = 0;
    const chat: ReaderChat = async (_c, _m, _t, _s, opts) => {
      seen.push(opts);
      n++;
      if (n === 1) throw new ModelError("slow down", 429, 7);
      if (n === 2) throw new ModelError("response_format is not supported", 400);
      return { content: "Here you go:\n```json\n" + answer + "\n```", toolCalls: [] };
    };
    const reader = createReader({
      config,
      chat,
      persist: false,
      wait: async (s) => void waits.push(s),
    });
    const out = await reader.readAll([product], () => {});
    expect(out.get(product.path)?.items).toHaveLength(1);
    expect(waits).toEqual([7]);
    expect(seen.map((o) => o?.json)).toEqual([true, true, false]);
  });

  it("stops at a refused key, leaving the docs to the rules", async () => {
    let calls = 0;
    const chat: ReaderChat = async () => {
      calls++;
      throw new ModelError("Groq refused the key.", 401);
    };
    const docs = [product, doc("docs/other.md", product.content!.replace("Product", "Other"))];
    let last: { read: number; failed: number; error?: string } = { read: 0, failed: 0 };
    const out = await createReader({ config, chat, persist: false, concurrency: 1 }).readAll(
      docs,
      (p) => (last = p),
    );
    expect(out.size).toBe(0);
    expect(calls).toBe(1);
    expect(last).toMatchObject({ read: 0, failed: 1, error: "Groq refused the key." });
  });

  it("leaves docs rules read exactly, and short ones, to the rules", () => {
    expect(worthReading(product)).toBe(true);
    expect(worthReading(doc("specs/001-login/spec.md", product.content!))).toBe(false);
    expect(worthReading(doc("CHANGELOG.md", "# Changelog\n\n## 1.0.0\n\n- First\n"))).toBe(false);
    expect(worthReading(doc("docs/tiny.md", "# Tiny\n\nHello.\n"))).toBe(false);
  });
});

describe("what the model sees", () => {
  it("numbers lines and leaves code out, except diagrams", () => {
    const d = doc(
      "a.md",
      "# A\n\n```ts\nconst x = 1;\nconst y = 2;\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```\n",
    );
    expect(numberedDoc(d, d.content!)).toBe(
      [
        "1| # A",
        "3| ```ts",
        "4| (2 lines of ts)",
        "6| ```",
        "8| ```mermaid",
        "9| flowchart LR",
        "10|   A --> B",
        "11| ```",
      ].join("\n"),
    );
  });

  it("shows a long doc as an outline", () => {
    const body = Array.from(
      { length: 400 },
      (_, i) =>
        `## Part ${i}\n\nFirst line of part ${i}. ${"word ".repeat(30)}\n\nSecond paragraph.\n`,
    ).join("\n");
    const d = doc("long.md", `# Long\n\n${body}`);
    const seen = numberedDoc(d, d.content!);
    expect(seen.startsWith("(a long document")).toBe(true);
    expect(seen).toContain("| ## Part 1");
    expect(seen).not.toContain("Second paragraph");
    expect(seen.length).toBeLessThan(25_000);
  });

  it("finds the JSON in an answer with reasoning or fences around it", () => {
    expect(parseJson('<think>hmm {"no":1}</think>\n{"items":[]}')).toEqual({ items: [] });
    expect(() => parseJson("I can't help with that.")).toThrow();
  });
});
