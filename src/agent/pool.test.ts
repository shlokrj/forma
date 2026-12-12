import { describe, expect, it } from "vitest";
import { createPool } from "./pool.js";
import { ModelError } from "./provider.js";

const env = { GROQ_API_KEY: "q", GEMINI_API_KEY: "g" };
const list = async (cfg: { provider: string }) => [
  { id: cfg.provider === "gemini" ? "gemini-3.8-flash" : "openai/gpt-oss-120b" },
];

describe("createPool", () => {
  it("asks Groq, and reads docs with Gemini", async () => {
    const pool = createPool({ env, list });
    expect((await pool.pick("ask")).config?.provider).toBe("groq");
    expect((await pool.pick("read")).config?.provider).toBe("gemini");
    expect((await pool.all()).map((m) => m.model)).toEqual([
      "openai/gpt-oss-120b",
      "gemini-3.8-flash",
    ]);
  });

  it("passes over a model that is used up until its limit is back", async () => {
    let now = 0;
    const pool = createPool({ env, list, now: () => now });
    const { config } = await pool.pick("ask");
    pool.spend(config!, new ModelError("used up", 429, 600, true));
    expect((await pool.pick("ask")).config?.provider).toBe("gemini");
    now = 601_000;
    expect((await pool.pick("ask")).config?.provider).toBe("groq");
  });

  it("uses the other model when one can't be reached, and says why when none can", async () => {
    const down = async (cfg: { provider: string }) => {
      if (cfg.provider === "groq") throw new Error("Groq refused the key.");
      return list(cfg);
    };
    const pool = createPool({ env, list: down });
    expect((await pool.pick("ask")).config?.provider).toBe("gemini");
    const alone = createPool({ env: { GROQ_API_KEY: "q" }, list: down });
    expect(await alone.pick("ask")).toEqual({
      config: null,
      source: "env",
      error: "Groq refused the key.",
    });
  });
});
