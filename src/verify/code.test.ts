import { describe, expect, it } from "vitest";
import type { CodeIndex, ConfigValue } from "../code/types.js";
import type { Entity, ProjectModel } from "../model/types.js";
import type { ScannedDoc } from "../scan.js";
import { checkPaths, checkValues, checkWork, nearest, pathsIn } from "./code.js";
import { concepts } from "./text.js";
import type { Claim } from "./types.js";

const anchor = (path: string, line = 1) => ({ path, startLine: line, endLine: line });

const index = (over: Partial<CodeIndex>): CodeIndex => ({
  files: [],
  paths: [],
  symbols: [],
  routes: [],
  config: [],
  skipped: [],
  ...over,
});

const config = (name: string, raw: string, number: number, extra: Partial<ConfigValue> = {}) => ({
  name,
  raw,
  number,
  anchor: anchor("src/config.ts", 3),
  ...extra,
});

const claim = (subject: string, value: number, extra: Partial<Claim> = {}): Claim => ({
  id: `claim:${subject}`,
  subject,
  text: subject,
  quantity: { value, dim: "time", raw: `${value} seconds` },
  concepts: concepts(subject),
  anchor: anchor("docs/spec.md", 10),
  ...extra,
});

describe("checkValues", () => {
  it("verifies and contradicts stated amounts against config values", () => {
    const code = index({
      config: [config("SESSION_TTL_SECONDS", "7 * 24 * 60 * 60", 604800, { unit: "s" })],
    });
    const [ok] = checkValues([claim("Session expiry", 604800)], code);
    expect(ok).toMatchObject({ status: "verified", kind: "value-vs-code" });
    const [bad] = checkValues([claim("Session expiry", 86400)], code);
    expect(bad).toMatchObject({ status: "contradicted" });
    expect(bad!.message).toContain("7 days");
  });

  it("tries common units when the code gives none", () => {
    const code = index({ config: [config("session.lifetime", "120", 120)] });
    const [found] = checkValues([claim("Session lifetime", 7200)], code);
    expect(found).toMatchObject({ status: "verified" });
    expect(found!.message).toContain("if in minutes");
    expect(found!.confidence).toBeLessThan(1);
  });

  it("does not read a number as a time unless its name holds one", () => {
    // "a long run would test a ten-minute claim" is not about the share of data held out to test.
    const text =
      "How long the observation lasted is reported beside the verdict and decides nothing: a long run whose articles were each seen twice ten minutes apart would test a ten-minute claim.";
    const code = index({ config: [config("test_size", "0.2", 0.2)] });
    expect(checkValues([claim(text, 600)], code)).toEqual([]);
  });

  it("matches named settings by key, not by a shared last word", () => {
    const code = index({
      config: [config("monica.free_contact_limit", "30", 30), config("limit", "1", 1)],
    });
    const count = { value: 30, dim: "count" as const, raw: "30" };
    const [found] = checkValues(
      [
        claim("MONICA_FREE_CONTACT_LIMIT", 30, {
          quantity: count,
          key: "MONICA_FREE_CONTACT_LIMIT",
        }),
      ],
      code,
    );
    expect(found).toMatchObject({ status: "verified" });
    expect(found!.evidence[0]!.label).toBe("monica.free_contact_limit = 30");
    expect(
      checkValues(
        [claim("MONICA_FREE_VAULT_LIMIT", 1, { quantity: count, key: "MONICA_FREE_VAULT_LIMIT" })],
        code,
      ),
    ).toEqual([]);
  });

  it("needs a count to count what the setting is named for", () => {
    const code = index({ config: [config("MAX_STATES", "8", 8)] });
    const columns = { value: 4, dim: "count" as const, raw: "4 columns", noun: "column" };
    expect(
      checkValues([claim("at most 8 states on a grid of", 4, { quantity: columns })], code),
    ).toEqual([]);
  });
});

describe("pathsIn", () => {
  it("finds repo paths and skips urls, placeholders and globs", () => {
    expect(pathsIn("Create `app/Models/Group.php` and src/auth/session.ts.")).toEqual([
      "app/Models/Group.php",
      "src/auth/session.ts",
    ]);
    expect(pathsIn("See https://example.com/docs/a.md and github.com/x/y.js")).toEqual([]);
    expect(pathsIn("Write resources/docs/api-changelog/YYYY-MM-DD.php")).toEqual([]);
    expect(pathsIn("Every src/**/*.ts file and {name}/index.ts")).toEqual([]);
  });
});

describe("nearest", () => {
  it("suggests a renamed or renumbered file, not a merely similar one", () => {
    const dir = ["app/Actions/DeliverNotifications.php", "app/Actions/DestroyApiKey.php"];
    expect(nearest("app/Actions/DeliverNotification.php", dir)).toBe(dir[0]);
    expect(nearest("app/Actions/DestroyPasskey.php", dir)).toBeNull();
    expect(nearest("docs/api/08-vaults.php", ["docs/api/05-vaults.php"])).toBe(
      "docs/api/05-vaults.php",
    );
  });
});

const doc = (path: string, items: { text: string; checked: boolean | null; line: number }[]) =>
  ({
    path,
    classification: { kind: "plan", confidence: 1, reasons: [] },
    listItems: items.map((i) => ({
      text: i.text,
      checked: i.checked,
      depth: 1,
      ordered: false,
      sectionId: null,
      anchor: anchor(path, i.line),
    })),
    paragraphs: [],
  }) as unknown as ScannedDoc;

describe("checkPaths", () => {
  const code = index({
    paths: ["app/Actions/DeliverNotifications.php", "app/Models/Group.php", "routes/web.php"],
  });
  const run = (items: Parameters<typeof doc>[1]) =>
    checkPaths([doc("specs/001-x/tasks.md", items)], code, () => "task:x");

  it("verifies ticked tasks whose files exist", () => {
    expect(run([{ text: "Create app/Models/Group.php", checked: true, line: 3 }])).toMatchObject([
      { status: "verified", kind: "path", claim: { entityId: "task:x" } },
    ]);
  });

  it("flags ticked tasks whose files are gone, with a likely rename", () => {
    const [f] = run([
      { text: "In app/Actions/DeliverNotification.php, abandon …", checked: true, line: 4 },
    ]);
    expect(f).toMatchObject({ status: "missing" });
    expect(f!.message).toContain("A similar file is there: DeliverNotifications.php.");
  });

  it("doesn't call a test fixture that is there missing", () => {
    const prose = [{ text: "Examples are in app/fixtures/chat.json", checked: null, line: 8 }];
    const [gone] = checkPaths([doc("docs/guide.md", prose)], code, () => undefined);
    expect(gone?.status).toBe("stale");
    const there = checkPaths([doc("docs/guide.md", prose)], code, () => undefined, {
      present: ["app/fixtures/chat.json"],
    });
    expect(there.every((f) => f.status === "verified")).toBe(true);
  });

  it("doesn't call a copy's destination, a git-ignored file or a placeholder missing", () => {
    const at = (text: string) => [{ text, checked: null, line: 8 }];
    const check = (text: string) =>
      checkPaths([doc("docs/guide.md", at(text))], code, () => undefined, {
        gitignored: (p) => p.endsWith(".mp4"),
      });
    expect(check("Copy app/Models/Group.php to app/Shared/group.php.")).toEqual([]);
    expect(check("Download the demo video to app/videos/VID01.mp4")).toEqual([]);
    expect(check("Place the export at app/overlays/CASE.json")).toEqual([]);
    // A plain mention of a file that is not there is still stale.
    expect(check("Groups are saved by app/Actions/SaveGroup.php")[0]?.status).toBe("stale");
  });

  it("leaves plans, removals and other repos alone", () => {
    expect(
      run([
        { text: "Create app/Actions/Archive.php", checked: false, line: 5 },
        { text: "Delete app/Actions/Old.php", checked: true, line: 6 },
        { text: "Like vendor/foo/bar.php upstream", checked: true, line: 7 },
      ]),
    ).toEqual([]);
  });

  it("calls a prose mention of a missing file stale, in living docs only", () => {
    const prose = [
      { text: "Groups are saved by app/Actions/SaveGroup.php", checked: null, line: 8 },
    ];
    expect(checkPaths([doc("docs/guide.md", prose)], code, () => undefined)).toMatchObject([
      { status: "stale", confidence: 0.6 },
    ]);
    // A feature folder's notes and agent tooling describe other times and runtime files.
    expect(run(prose)).toEqual([]);
    expect(checkPaths([doc(".claude/skills/x.md", prose)], code, () => undefined)).toEqual([]);
    const runtime = [{ text: "Logs go to app/Actions/laravel.log", checked: null, line: 9 }];
    expect(checkPaths([doc("docs/guide.md", runtime)], code, () => undefined)).toEqual([]);
  });
});

describe("checkWork", () => {
  const entity = (name: string, status: Entity["status"]): Entity => ({
    id: `requirement:${name}`,
    type: "requirement",
    name,
    aliases: [],
    confidence: 1,
    sources: [{ anchor: anchor("docs/spec.md", 5), sectionId: null, evidence: "" }],
    status,
    attrs: {},
    facts: [],
    items: [],
  });
  const code = index({
    files: [
      {
        path: "src/auth/session.ts",
        lang: "ts",
        lines: 20,
        test: false,
        words: ["argon2", "hash", "password", "session"],
      },
      {
        path: "src/tasks/tasks.ts",
        lang: "ts",
        lines: 20,
        test: false,
        words: ["assign", "create", "task", "tasks"],
      },
      {
        path: ".specify/scripts/hash.py",
        lang: "py",
        lines: 9,
        test: false,
        words: ["hash", "password"],
      },
    ],
    symbols: [
      { name: "hashPassword", kind: "function", anchor: anchor("src/auth/session.ts", 14) },
    ],
  });
  const model = (...entities: Entity[]): ProjectModel => ({ entities, relations: [], tokens: [] });

  it("finds the file that does what a done requirement says", () => {
    const [f] = checkWork(
      model(entity("Passwords are hashed with argon2", "done")),
      code,
      new Set(),
    );
    expect(f).toMatchObject({
      status: "verified",
      evidence: [{ kind: "symbol", label: "hashPassword" }],
    });
  });

  it("reports partial matches, and never raises an alert", () => {
    const found = checkWork(
      model(
        entity("Users can reset a forgotten password", "done"),
        entity("Drag tasks between columns", "planned"),
        entity("Export everything to PDF", "done"),
        entity("Run the whole test suite", "done"),
      ),
      code,
      new Set(),
    );
    expect(found.map((f) => [f.claim.text, f.status])).toEqual([
      ["Users can reset a forgotten password", "partial"],
    ]);
  });
});
