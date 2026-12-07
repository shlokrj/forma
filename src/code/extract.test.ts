import { describe, expect, it } from "vitest";
import { codeLang, extractCode, fileRoute, isTestPath, normalizeRoute } from "./extract.js";
import type { CodeLang } from "./types.js";

const symbols = (path: string, content: string) =>
  extractCode(path, codeLang(path)!, content).symbols.map((s) => [
    s.kind,
    s.name,
    s.anchor.startLine,
  ]);
const routes = (path: string, content: string, lang?: CodeLang) =>
  extractCode(path, lang ?? codeLang(path)!, content).routes.map((r) => `${r.method} ${r.path}`);
const config = (path: string, content: string) =>
  extractCode(path, codeLang(path)!, content).config.map(({ anchor: _a, ...c }) => c);

describe("codeLang", () => {
  it("picks source files and leaves out generated ones", () => {
    expect(codeLang("src/app.tsx")).toBe("ts");
    expect(codeLang("app/Models/Group.php")).toBe("php");
    expect(codeLang(".env.example")).toBe("env");
    expect(codeLang("api/.env")).toBe("env");
    expect(codeLang("dist/app.min.js")).toBeNull();
    expect(codeLang("src/types.d.ts")).toBeNull();
    expect(codeLang("resources/views/home.blade.php")).toBeNull();
    expect(codeLang("README.md")).toBeNull();
    expect(codeLang("Makefile")).toBeNull();
  });

  it("spots tests", () => {
    expect(isTestPath("src/auth.test.ts")).toBe(true);
    expect(isTestPath("tests/Unit/GroupTest.php")).toBe(true);
    expect(isTestPath("pkg/session_test.go")).toBe(true);
    expect(isTestPath("test_auth.py")).toBe(true);
    expect(isTestPath("src/auth/session.ts")).toBe(false);
  });
});

describe("symbols", () => {
  it("reads TypeScript declarations", () => {
    const src = [
      "export const SESSION_TTL = 7 * 24 * 60 * 60;",
      "export async function createSession(userId: string) {",
      "  return 1;",
      "}",
      "export class SessionStore {",
      "  async revoke(id: string): Promise<void> {",
      "  }",
      "}",
      "export interface Session { id: string }",
      "export type Role = 'admin' | 'member';",
      "const hash = async (pw: string) => pw;",
      "  if (x) {",
    ].join("\n");
    expect(symbols("src/session.ts", src)).toEqual([
      ["const", "SESSION_TTL", 1],
      ["function", "createSession", 2],
      ["class", "SessionStore", 5],
      ["method", "revoke", 6],
      ["interface", "Session", 9],
      ["type", "Role", 10],
      ["function", "hash", 11],
    ]);
  });

  it("reads Python, Go, PHP and Ruby", () => {
    expect(
      symbols("a.py", "class Group:\n    def add_member(self):\n        pass\ndef main():"),
    ).toEqual([
      ["class", "Group", 1],
      ["method", "add_member", 2],
      ["function", "main", 4],
    ]);
    expect(
      symbols(
        "a.go",
        "type Store struct {\nfunc (s *Store) Revoke(id string) {\nfunc New() *Store {",
      ),
    ).toEqual([
      ["class", "Store", 1],
      ["method", "Revoke", 2],
      ["function", "New", 3],
    ]);
    expect(
      symbols(
        "app/Models/Group.php",
        "final class Group extends Model\n{\n    public function members(): HasMany\n",
      ),
    ).toEqual([
      ["class", "Group", 1],
      ["method", "members", 3],
    ]);
    expect(symbols("a.rb", "module Billing\n  class Invoice\n    def paid?\n")).toEqual([
      ["class", "Billing", 1],
      ["class", "Invoice", 2],
      ["method", "paid?", 3],
    ]);
  });

  it("reads only the script block of Vue files", () => {
    expect(
      symbols(
        "Login.vue",
        "<template>\n  <form>\n</template>\n<script setup>\nfunction submit() {}\n</script>",
      ),
    ).toEqual([["function", "submit", 5]]);
  });
});

describe("routes", () => {
  it("reads Express, FastAPI, Flask, Laravel, Rails, Go and Spring routes", () => {
    expect(
      routes("server.ts", "app.post('/api/sessions', login);\nrouter.get(`/users/:id`, h)"),
    ).toEqual(["POST /api/sessions", "GET /users/:id"]);
    expect(
      routes("main.py", '@app.get("/items/{item_id}")\n@bp.route("/login", methods=["POST"])'),
    ).toEqual(["GET /items/:item_id", "POST /login"]);
    expect(
      routes(
        "routes/web.php",
        "Route::get('groups/{group}', [GroupController::class, 'show']);\nRoute::resource('photos', PhotoController::class);",
      ),
    ).toEqual(["GET /groups/:group", "RESOURCE /photos"]);
    expect(
      routes("config/routes.rb", "  get '/health', to: 'health#show'\n  resources :invoices"),
    ).toEqual(["GET /health", "RESOURCE /invoices"]);
    expect(routes("main.go", 'mux.HandleFunc("/healthz", h)\nr.POST("/login", login)')).toEqual([
      "ANY /healthz",
      "POST /login",
    ]);
    expect(routes("A.java", '  @PostMapping("/orders")')).toEqual(["POST /orders"]);
  });

  it("reads file-based routes", () => {
    expect(fileRoute("app/(marketing)/pricing/page.tsx")).toEqual({
      method: "PAGE",
      path: "/pricing",
    });
    expect(fileRoute("src/app/api/users/[id]/route.ts")).toEqual({
      method: "ANY",
      path: "/api/users/:id",
    });
    expect(fileRoute("app/page.tsx")).toEqual({ method: "PAGE", path: "/" });
    expect(fileRoute("pages/blog/[slug].tsx")).toEqual({ method: "PAGE", path: "/blog/:slug" });
    expect(fileRoute("pages/index.tsx")).toEqual({ method: "PAGE", path: "/" });
    expect(fileRoute("pages/_app.tsx")).toBeNull();
    expect(fileRoute("src/routes/settings/+page.svelte")).toEqual({
      method: "PAGE",
      path: "/settings",
    });
    expect(fileRoute("app/layout.tsx")).toBeNull();
    expect(fileRoute("app/Models/Group.php")).toBeNull();
  });

  it("normalizes parameters", () => {
    expect(normalizeRoute("users/{id}")).toBe("/users/:id");
    expect(normalizeRoute("/users/<int:id>/")).toBe("/users/:id");
    expect(normalizeRoute("")).toBe("/");
  });
});

describe("config", () => {
  it("reads constants with their values and units", () => {
    expect(
      config(
        "src/auth/session.ts",
        "export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;\nconst MAX_LOGIN_ATTEMPTS = 5;\nconst name = getName();",
      ),
    ).toEqual([
      { name: "SESSION_TTL_SECONDS", raw: "7 * 24 * 60 * 60", number: 604800, unit: "s" },
      { name: "MAX_LOGIN_ATTEMPTS", raw: "5", number: 5 },
    ]);
  });

  it("names settings in config files after the file", () => {
    expect(
      config(
        "config/session.php",
        "return [\n    'driver' => env('SESSION_DRIVER', 'database'),\n    'lifetime' => env('SESSION_LIFETIME', 120),\n    'path' => '/',\n];",
      ),
    ).toEqual([
      { name: "session.driver", raw: "'database'", text: "database" },
      { name: "session.lifetime", raw: "120", number: 120 },
      { name: "session.path", raw: "'/'", text: "/" },
    ]);
  });

  it("reads settings with tell-tale names outside config files", () => {
    expect(
      config(
        "src/server.ts",
        "  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 },\n  name: 'sid',\n  expiresIn: '24h',",
      ),
    ).toEqual([
      { name: "cookie.maxAge", raw: "7 * 24 * 60 * 60 * 1000", number: 604800000, unit: "ms" },
      { name: "expiresIn", raw: "'24h'", number: 86400, unit: "s", text: "24h" },
    ]);
  });

  it("reads env files", () => {
    expect(
      config(".env.example", '# comment\nSESSION_LIFETIME=120\nAPP_NAME="Monica"\nEMPTY='),
    ).toEqual([
      { name: "SESSION_LIFETIME", raw: '"120"', number: 120 },
      { name: "APP_NAME", raw: '"Monica"', text: "Monica" },
    ]);
  });
});

describe("comments", () => {
  it("ignores routes and values in comments, but not Rust attributes", () => {
    expect(routes("a.ts", '// app.get("/x", handler)\n/* app.post("/y") */')).toEqual([]);
    expect(routes("a.rs", '#[get("/health")]\nfn health() {}')).toEqual(["GET /health"]);
    expect(config("a.py", "# TIMEOUT = 30\nTIMEOUT = 60")).toMatchObject([{ number: 60 }]);
  });
});
