import { describe, expect, it } from "vitest";
import { cleanName, mentions, nameSimilarity, sameName, slug, stem, tokens } from "./normalize.js";

describe("tokens", () => {
  it("lowercases, drops filler words, stems plurals and expands abbreviations", () => {
    expect(tokens("The Users' Auth tokens")).toEqual(["user", "authentication", "token"]);
    expect(tokens("DB migrations")).toEqual(["database", "migration"]);
    expect(tokens("Sign in / Log-in / login")).toEqual(["signin", "signin", "signin"]);
    expect(tokens("**Password** `reset`")).toEqual(["password", "reset"]);
    expect(tokens("<br/>Web app")).toEqual(["web", "app"]);
  });

  it.each([
    ["stories", "story"],
    ["classes", "class"],
    ["status", "status"],
    ["tasks", "task"],
    ["running", "run"],
    ["sing", "sing"],
  ])("stem %s -> %s", (w, s) => {
    expect(stem(w)).toBe(s);
  });
});

describe("cleanName", () => {
  it("strips numbering, markup and trailing punctuation", () => {
    expect(cleanName("1. Ingestion")).toBe("Ingestion");
    expect(cleanName("**Login form**:")).toBe("Login form");
    expect(cleanName("② Unity Catalog volume")).toBe("Unity Catalog volume");
    expect(cleanName("iv) Views")).toBe("Views");
    expect(cleanName("📋 Team Member Checklist")).toBe("Team Member Checklist");
    expect(cleanName("🛠️ Tools and 🧪 tests")).toBe("Tools and 🧪 tests");
  });
});

describe("nameSimilarity", () => {
  it("scores identical, contained and unrelated names", () => {
    expect(nameSimilarity("Authentication", "auth")).toBe(1);
    expect(nameSimilarity("Authentication", "User authentication")).toBe(0.8);
    expect(nameSimilarity("Tasks", "task")).toBe(1);
    expect(nameSimilarity("Billing", "Authentication")).toBe(0);
    expect(sameName("Job queue", "Job queues")).toBe(true);
    expect(sameName("Web app", "Web app server config")).toBe(false);
  });
});

describe("mentions", () => {
  it("needs every token of the name in the text", () => {
    expect(mentions("Authentication (sign in, sessions)", "Authentication")).toBe(true);
    expect(mentions("Started on password reset.", "Password reset")).toBe(true);
    expect(mentions("Email notifications", "Notifications")).toBe(true);
    expect(mentions("Reset tokens", "Password reset")).toBe(false);
  });

  it("ignores very short one-word names", () => {
    expect(mentions("use the API", "API")).toBe(false);
    expect(mentions("API server down", "API server")).toBe(true);
  });
});

describe("slug", () => {
  it("makes url-safe ids", () => {
    expect(slug("ADR 001: use Postgres")).toBe("adr-001-use-postgres");
    expect(slug("Ünïcödé")).toBe("unicode");
    expect(slug("!!!")).toBe("item");
  });
});
