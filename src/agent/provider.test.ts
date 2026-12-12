import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chat, ModelError } from "./provider.js";

/** Gemini's answer when a quota is used up, as its OpenAI-style API sends it. */
const geminiLimit = (quotaId: string) =>
  JSON.stringify([
    {
      error: {
        code: 429,
        message: `You exceeded your current quota. Please retry in 41.2s. Quota exceeded for metric: generate_content_free_tier_requests, quota id: ${quotaId}`,
        status: "RESOURCE_EXHAUSTED",
        details: [{ retryDelay: "41s" }],
      },
    },
  ]);

describe("rate limits", () => {
  let server: Server;
  let body = "";
  let base = "";
  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.writeHead(429, { "content-type": "application/json" });
      res.end(body);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const call = async () => {
    try {
      await chat(
        { provider: "gemini", label: "Google Gemini", baseUrl: base, model: "m" },
        [],
        null,
      );
    } catch (err) {
      return err as ModelError;
    }
    throw new Error("no error");
  };

  it("tells a day's quota from a minute's, and reads how long to wait", async () => {
    body = geminiLimit("GenerateRequestsPerDayPerProjectPerModel-FreeTier");
    const day = await call();
    expect(day).toMatchObject({ status: 429, daily: true, retryAfter: 42 });
    expect(day.message).toContain("for today");

    body = geminiLimit("GenerateRequestsPerMinutePerProjectPerModel-FreeTier");
    const minute = await call();
    expect(minute.daily).toBeUndefined();
    expect(minute.retryAfter).toBe(42);
    expect(minute.message).toContain("Try again in a minute");
  });
});
