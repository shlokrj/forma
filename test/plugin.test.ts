import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { PACKAGE, SERVER_NAME } from "../src/idea/folder.js";
import { TOOLS } from "../src/mcp/server.js";

const json = async <T>(p: string) => JSON.parse(await readFile(p, "utf8")) as T;
interface Plugin {
  name: string;
  version: string;
}

describe("the Claude Code plugin", () => {
  it("is listed in the marketplace at the version it says it is", async () => {
    const plugin = await json<Plugin>("plugins/claude-code/.claude-plugin/plugin.json");
    const market = await json<{ plugins: (Plugin & { source: string })[] }>(
      ".claude-plugin/marketplace.json",
    );
    const listed = market.plugins.find((p) => p.name === plugin.name);
    expect(listed?.source).toBe("./plugins/claude-code");
    expect(listed?.version).toBe(plugin.version);
  });

  it("starts the published server", async () => {
    const mcp = await json<{ mcpServers: Record<string, { command: string; args: string[] }> }>(
      "plugins/claude-code/.mcp.json",
    );
    expect(mcp.mcpServers[SERVER_NAME]).toEqual({
      command: "npx",
      args: ["-y", PACKAGE, "mcp"],
    });
  });

  it("names only tools the server has", async () => {
    const names = new Set(TOOLS.map((t) => t.name));
    for (const skill of ["idea", "check", "build"]) {
      const text = await readFile(`plugins/claude-code/skills/${skill}/SKILL.md`, "utf8");
      expect(text).toMatch(new RegExp(`^---\\nname: ${skill}\\ndescription: .+\\n---\\n`));
      for (const [, tool] of text.matchAll(/`([a-z]+_[a-z_]+)`/g)) expect(names).toContain(tool);
    }
  });
});
