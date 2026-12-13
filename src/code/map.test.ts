import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { importsIn } from "./imports.js";
import { indexCode } from "./index.js";
import { buildCodeMap, groupFiles, humanize } from "./map.js";
import type { CodeFile } from "./types.js";

describe("importsIn", () => {
  it("reads TypeScript imports, re-exports, dynamic imports and requires", () => {
    const src = [
      'import { a } from "./a.js";',
      'import type { B } from "../b";',
      'export * from "./c.js";',
      "import {",
      "  d,",
      '} from "@acme/ui";',
      'const e = await import("./e");',
      'const f = require("express");',
      'import "./side-effect.css";',
    ].join("\n");
    expect(importsIn("ts", src).map((i) => [i.spec, i.line])).toEqual([
      ["./a.js", 1],
      ["../b", 2],
      ["./c.js", 3],
      ["@acme/ui", 6],
      ["./e", 7],
      ["express", 8],
      ["./side-effect.css", 9],
    ]);
  });

  it("reads Python, Go, Rust, Java and Ruby imports", () => {
    expect(
      importsIn("py", "from .models import User\nfrom . import db, auth\nimport os, app.core").map(
        (i) => i.spec,
      ),
    ).toEqual([".models", ".db", ".auth", "os", "app.core"]);
    expect(
      importsIn("go", 'import (\n  "fmt"\n  api "github.com/acme/x/api"\n)').map((i) => i.spec),
    ).toEqual(["fmt", "github.com/acme/x/api"]);
    expect(importsIn("rust", "use crate::db::Pool;\npub mod routes;").map((i) => i.spec)).toEqual([
      "crate::db::Pool",
      "mod:routes",
    ]);
    expect(importsIn("java", "import com.acme.data.Repo;").map((i) => i.spec)).toEqual([
      "com.acme.data.Repo",
    ]);
    expect(
      importsIn("rb", "require_relative 'lib/x'\nrequire 'stripe'").map((i) => i.spec),
    ).toEqual(["./lib/x", "stripe"]);
  });
});

describe("humanize", () => {
  it("turns folder and package names into words", () => {
    expect(humanize("session-store")).toBe("Session store");
    expect(humanize("api")).toBe("API");
    expect(humanize("@acme/web-ui")).toBe("Web UI");
    expect(humanize("UserSettings")).toBe("User settings");
  });
});

const file = (p: string, lines = 50): CodeFile => ({
  path: p,
  lang: "ts",
  lines,
  test: false,
  words: [],
});

describe("groupFiles", () => {
  it("makes a small project's folders and top files parts of their own", () => {
    const groups = groupFiles(
      ["src/server.ts", "src/db.ts", "src/auth/session.ts", "src/tasks/tasks.ts"].map((p) =>
        file(p),
      ),
    );
    expect(groups.map((g) => g.dir).sort()).toEqual([
      "src/auth",
      "src/db.ts",
      "src/server.ts",
      "src/tasks",
    ]);
  });

  it("splits both halves of a repo and keeps config files apart", () => {
    const paths = [
      ...Array.from({ length: 20 }, (_, i) => `web/src/components/C${i}.tsx`),
      ...Array.from({ length: 6 }, (_, i) => `web/src/pages/P${i}.tsx`),
      ...Array.from({ length: 10 }, (_, i) => `server/app/api/r${i}.py`),
      ...Array.from({ length: 8 }, (_, i) => `server/app/models/m${i}.py`),
      ...Array.from({ length: 12 }, (_, i) => `examples/demo${i}/main.py`),
      "web/vite.config.ts",
    ];
    const dirs = groupFiles(paths.map((p) => file(p))).map((g) => `${g.dir}${g.setup ? "*" : ""}`);
    expect(dirs).toContain("web/src/components");
    expect(dirs).toContain("server/app/api");
    expect(dirs).toContain("server/app/models");
    // Examples stay one part, and config files are setup.
    expect(dirs).toContain("examples");
    expect(dirs).toContain("*");
    expect(dirs.length).toBeLessThanOrEqual(16);
  });
});

describe("buildCodeMap", () => {
  let dir = "";
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const write = async (files: Record<string, string>) => {
    dir = await mkdtemp(path.join(tmpdir(), "forma-map-"));
    for (const [p, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, p)), { recursive: true });
      await writeFile(path.join(dir, p), text);
    }
    const index = await indexCode(dir, Object.keys(files));
    return buildCodeMap(dir, index);
  };

  it("links parts by their imports, through aliases and workspace packages", async () => {
    const map = await write({
      "package.json": JSON.stringify({ name: "shop", workspaces: ["packages/*"] }),
      "packages/ui/package.json": JSON.stringify({ name: "@shop/ui" }),
      "packages/ui/src/index.ts": "export const Button = 1;",
      "apps/web/tsconfig.json": '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
      "apps/web/src/page.tsx":
        'import { Button } from "@shop/ui";\nimport { get } from "@/lib/api";',
      "apps/web/src/lib/api.ts": 'import Stripe from "stripe";\nexport const get = 1;',
      "apps/api/main.py": "from app.db import session\nimport stripe",
      "apps/api/app/db.py": "import psycopg2\nsession = 1",
      "apps/api/app/__init__.py": "",
      "apps/api/pyproject.toml": "",
      "docker-compose.yml": "services:\n  db:\n    image: postgres:16\n",
    });
    const name = (id: string) => map.parts.find((p) => p.id === id)?.name;
    const links = map.links.map((l) => `${name(l.from)} → ${name(l.to)}`);
    expect(links).toContain("Web → UI");
    expect(map.services.map((s) => s.name).sort()).toEqual(["Postgres", "Stripe"]);
    const postgres = map.services.find((s) => s.name === "Postgres")!;
    expect(postgres.runs).toBe("docker-compose.yml");
    expect(postgres.users.map((u) => u.path)).toEqual(["apps/api/app/db.py"]);
    expect(map.langs.map((l) => l.lang)).toEqual(["ts", "py"]);
  });

  it("resolves Go modules and Rust crates", async () => {
    const map = await write({
      "go.mod": "module github.com/acme/svc\n\ngo 1.22\n",
      "cmd/svc/main.go": 'package main\n\nimport "github.com/acme/svc/store"\n',
      "store/store.go": 'package store\n\nimport "github.com/redis/go-redis/v9"\n',
    });
    expect(map.links).toHaveLength(1);
    expect(map.parts.find((p) => p.id === map.links[0]!.to)?.folder).toBe("store");
    expect(map.parts.some((p) => p.entries.includes("cmd/svc/main.go"))).toBe(true);
  });
});
