import { describe, expect, it } from "vitest";
import { applyWords, checkWords, describeCode, describePrompt } from "./describe.js";
import type { CodeMap } from "./map.js";
import type { CodeIndex } from "./types.js";

const part = (id: string, name: string, files: string[]) => ({
  id,
  name,
  folder: id.slice(5),
  kind: "module" as const,
  files,
  lines: 40,
  langs: [{ lang: "ts" as const, files: files.length }],
  key: [{ path: files[0]!, users: 2 }],
  routes: 0,
  entries: [],
});

const map: CodeMap = {
  files: 3,
  lines: 120,
  tests: 0,
  langs: [{ lang: "ts", files: 3, lines: 120 }],
  frameworks: [],
  parts: [
    part("code:src/auth", "Auth", ["src/auth/session.ts"]),
    part("code:src/lib", "Lib", ["src/lib/mail.ts", "src/lib/retry.ts"]),
  ],
  links: [],
  services: [],
};

const code: CodeIndex = {
  files: [],
  paths: [],
  symbols: [
    {
      name: "createSession",
      kind: "function",
      anchor: { path: "src/auth/session.ts", startLine: 3, endLine: 3 },
    },
  ],
  routes: [],
  config: [],
  skipped: [],
};

describe("describe the code", () => {
  it("shows each part with its files and the names they define", () => {
    const prompt = describePrompt(map, code, "# Shop\nSells things.");
    expect(prompt).toContain("id: code:src/auth");
    expect(prompt).toContain("defines: createSession");
    expect(prompt).toContain("Sells things.");
  });

  it("keeps only answers about parts that exist, in the shape asked", () => {
    const words = checkWords(
      map,
      {
        about: "An online shop.",
        parts: [
          { id: "code:src/auth", name: "sign-in", summary: "Starts and ends sessions." },
          { id: "code:src/ghost", name: "Ghost", summary: "Not a real part." },
          { id: "code:src/lib", name: "src/lib/mail.ts", summary: "A path, not a name." },
        ],
      },
      "m1",
    );
    expect(words).toEqual({
      model: "m1",
      about: "An online shop.",
      parts: { "code:src/auth": { name: "Sign-in", summary: "Starts and ends sessions." } },
    });
    const applied = applyWords(map, words);
    expect(applied.parts[0]).toMatchObject({ name: "Auth", title: "Sign-in" });
    expect(applied.parts[1]!.title).toBeUndefined();
    expect(applied.describedBy).toBe("m1");
  });

  it("asks once and reads the answer", async () => {
    let asked = 0;
    const words = await describeCode({
      config: { provider: "custom", label: "Test", baseUrl: "http://x", model: "m1" },
      chat: async () => {
        asked++;
        return {
          content:
            '```json\n{"parts":[{"id":"code:src/lib","name":"Mail and retries","summary":"Sends email and retries failed calls."}]}\n```',
          toolCalls: [],
        };
      },
      map,
      code,
      readme: null,
      persist: false,
    });
    expect(asked).toBe(1);
    expect(words?.parts["code:src/lib"]?.name).toBe("Mail and retries");
  });
});
