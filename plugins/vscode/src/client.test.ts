import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { McpClient } from "./client";
import type { Drift } from "./view";

const cli = path.resolve(__dirname, "../../../src/cli.ts");
let root: string;
let client: McpClient;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "forma-vscode-"));
  await writeFile(path.join(root, "README.md"), "# App\n\nSessions expire after 24 hours.\n");
  await writeFile(
    path.join(root, "session.ts"),
    "export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;\n",
  );
  // Started from this checkout, where tsx is; the folder is given to the server.
  const repo = path.resolve(__dirname, "../../..");
  client = await McpClient.start(process.execPath, ["--import", "tsx", cli, "mcp", root], repo);
}, 20_000);

afterAll(async () => {
  client?.close();
  await rm(root, { recursive: true, force: true });
});

describe("the extension's MCP client", () => {
  it("asks Forma's own server, and gets its structured answers", async () => {
    const drift = await client.call<{ drift: Drift[] }>("doc_drift");
    expect(drift.isError).toBe(false);
    expect(drift.data?.drift[0]?.doc.at).toBe("README.md:3");
  });

  it("passes on what the server says it can't do", async () => {
    const check = await client.call("check_docs");
    expect(check.isError).toBe(true);
    expect(check.text).toMatch(/no idea/i);
  });

  it("says why when the server won't start", async () => {
    await expect(McpClient.start("forma-no-such-command", [], root)).rejects.toThrow(
      /didn't start|stopped/,
    );
  });
});
