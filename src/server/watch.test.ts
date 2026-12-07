import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scan, type ScanResult } from "../scan.js";
import { serve, type RunningServer, type ScanPayload } from "./server.js";
import { changeFilter, watchSource } from "./watch.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "forma-watch-"));
  await writeFile(path.join(dir, ".gitignore"), "storage/logs/\n*.local.md\n");
  await mkdir(path.join(dir, "docs"));
  await writeFile(
    path.join(dir, "docs", "spec.md"),
    "# Spec\n\n| Rule | Value |\n| -- | -- |\n| Session expiry | 24 hours |\n",
  );
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("changeFilter", () => {
  it("keeps changes that can alter the scan, commits included", async () => {
    const relevant = await changeFilter(dir, { exclude: ["drafts/"] });
    expect(relevant("docs/spec.md")).toBe(true);
    expect(relevant("src/auth/session.ts")).toBe(true);
    expect(relevant(".git/HEAD")).toBe(true);
    expect(relevant(".git/refs/heads/main")).toBe(true);
    expect(relevant(".git/objects/ab/cdef")).toBe(false);
    expect(relevant(".git/index.lock")).toBe(false);
    expect(relevant("node_modules/x/index.js")).toBe(false);
    expect(relevant("storage/logs/laravel.log")).toBe(false);
    expect(relevant("notes.local.md")).toBe(false);
    expect(relevant("drafts/idea.md")).toBe(false);
    expect(relevant("docs/.spec.md.swp")).toBe(false);
  });
});

const until = async (check: () => boolean, ms = 4000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe("watchSource", () => {
  it("reports a changed file once, after the changes settle", async () => {
    const result: ScanResult = await scan(dir);
    const reasons: string[] = [];
    const stop = await watchSource(
      dir,
      () => result,
      (r) => reasons.push(r),
      { debounceMs: 80 },
    );
    try {
      await new Promise((r) => setTimeout(r, 100));
      await writeFile(path.join(dir, "docs", "spec.md"), "# Spec\n\nchanged\n");
      await writeFile(path.join(dir, "docs", "spec.md"), "# Spec\n\nchanged again\n");
      await until(() => reasons.length > 0);
      await new Promise((r) => setTimeout(r, 200));
      expect(reasons).toEqual(["docs/spec.md changed"]);

      await writeFile(path.join(dir, "notes.local.md"), "ignored");
      await new Promise((r) => setTimeout(r, 250));
      expect(reasons).toHaveLength(1);
    } finally {
      stop();
    }
  });
});

describe("serve with watching", () => {
  let app: RunningServer | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  it("scans again when a file changes and tells the browser", async () => {
    app = await serve({ input: dir, webDir: null, port: 0, watch: { debounceMs: 50 } });
    const first = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
    expect(first.live).toBe("watching");

    const events = await fetch(`${app.url}/api/events`);
    const reader = events.body!.getReader();
    let text = "";
    void (async () => {
      for (;;) {
        const { value, done } = await reader.read().catch(() => ({ value: null, done: true }));
        if (done) break;
        text += new TextDecoder().decode(value);
      }
    })();

    await new Promise((r) => setTimeout(r, 100));
    await mkdir(path.join(dir, "src"));
    await writeFile(
      path.join(dir, "src", "session.ts"),
      "export const SESSION_TTL_SECONDS = 86400;\n",
    );

    // Leftover events from setting up the folder may start a scan first: wait for the one that
    // sees the new file.
    const next = await vi.waitFor(
      async () => {
        const body = (await (await fetch(`${app!.url}/api/scan`)).json()) as ScanPayload;
        const kinds = body.verification.findings.map((f) => [f.kind, f.status]);
        expect(kinds).toContainEqual(["value-vs-code", "verified"]);
        return body;
      },
      { timeout: 10_000, interval: 100 },
    );
    expect(next.scannedAt).not.toBe(first.scannedAt);
    await vi.waitFor(() =>
      expect(text).toMatch(/event: scan\ndata: \{"scannedAt":"[^"]+","reason":"[^"]+ changed"\}/),
    );
    await reader.cancel();
  }, 15_000);

  it("can be turned off", async () => {
    app = await serve({ input: dir, webDir: null, port: 0, watch: false });
    const body = (await (await fetch(`${app.url}/api/scan`)).json()) as ScanPayload;
    expect(body.live).toBe("off");
  });
});
