import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import { indexModel } from "./model";
import { projectStack, type StackLayer } from "./stack";

let layers: StackLayer[];

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  layers = projectStack(indexModel((await scan(root)).model));
});

describe("projectStack", () => {
  it("stacks what the project does over how it is built, and why", () => {
    expect(layers.map((l) => l.title)).toEqual([
      "What it does",
      "What people see",
      "The main parts",
      "What they use",
      "Further down",
      "What it all rests on",
      "Why it is built this way",
    ]);
  });

  it("puts each component one level below the deepest one that uses it", () => {
    const names = layers.map((l) => l.entities.map((e) => e.name));
    expect(names.slice(2, 6)).toEqual([
      ["Web app"],
      ["API server"],
      ["Database", "Job queue"],
      ["Mailer"],
    ]);
  });

  it("explains each layer from the docs", () => {
    const text = Object.fromEntries(layers.map((l) => [l.id, l.text]));
    expect(text.features).toBe(
      "3 features: Authentication, Tasks and Notifications. They rely on API server and Job queue.",
    );
    expect(text["level-0"]).toBe(
      "Web app. Nothing else in the system uses it, so this is where it starts. Web app uses API server.",
    );
    expect(text["level-2"]).toBe(
      "Database and Job queue. Used by API server. Job queue uses Mailer.",
    );
    expect(text["level-3"]).toBe(
      "Mailer. Used by Job queue. It uses nothing else, so the stack ends here.",
    );
    expect(text.decisions).toBe("1 decision underneath: Use Postgres (for Database).");
  });

  it("knows what each layer reaches below it", () => {
    const api = layers.find((l) => l.id === "level-1")!;
    expect(api.reaches).toEqual(["component:database", "component:job-queue"]);
  });
});
