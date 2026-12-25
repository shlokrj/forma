import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ModelError } from "../agent/provider.js";
import type { ReadyModel } from "../agent/pool.js";
import { scan, type ScanResult } from "../scan.js";
import { buildPrompt } from "./brief.js";
import { FILES } from "./files.js";
import { askAbout, checkForm, checkTurn, type IdeaQuery } from "./prompt.js";
import { featuresIn, nameIn, shapeByRules } from "./rules.js";
import { askIdea, shapeIdea } from "./shape.js";
import { findSignals, ruledOut } from "./signals.js";
import { suggestByRules } from "./suggest.js";

const CHORES =
  "A phone app called Fairshare for roommates to split chores. People can add a chore, swap turns with someone and see who is behind. It reminds whoever is next.";

const picks = (form: { files: { path: string; picked: boolean }[] }) =>
  form.files.filter((f) => f.picked).map((f) => f.path);

describe("what an idea names", () => {
  it("finds where it runs and what it deals with", () => {
    const s = findSignals(CHORES);
    for (const x of ["mobile", "accounts", "notify", "data"] as const) expect(s).toContain(x);
    for (const x of ["web", "payments", "ai", "cli"] as const) expect(s).not.toContain(x);
  });

  it("leaves out what is named only to rule it out", () => {
    const text = "A web app to log my runs, with no accounts and without any payments.";
    expect(findSignals(text)).not.toContain("accounts");
    expect(findSignals(text)).not.toContain("payments");
    expect(ruledOut(text)).toContain("accounts");
    expect(findSignals("Not a website, a command line tool")).toContain("cli");
  });
});

describe("shapeByRules", () => {
  it("takes the name and the features from the user's words", () => {
    expect(nameIn(CHORES)).toBe("Fairshare");
    expect(nameIn('a game named "Tiny Gardens" about moss')).toBe("Tiny Gardens");
    expect(nameIn("a thing called whatever you like")).toBeNull();
    expect(featuresIn(CHORES).map((f) => f.name)).toEqual([
      "Add a chore",
      "Swap turns with someone",
      "See who is behind",
    ]);
  });

  it("says enough in the summary", () => {
    expect(
      shapeByRules("A web app for birds. They upload a recording from a walk. More.").summary,
    ).toBe("A web app for birds. They upload a recording from a walk.");
  });

  it("reads a bulleted list as the features", () => {
    const f = featuresIn(
      "A recipe box.\n\n- **Import**: paste a link\n- Meal plan\n- Shopping list",
    );
    expect(f).toEqual([
      { name: "Import", what: "Paste a link" },
      { name: "Meal plan", what: "" },
      { name: "Shopping list", what: "" },
    ]);
  });

  it("connects only parts that are there", () => {
    for (const text of [
      CHORES,
      "a python library for dates",
      "a cli",
      "a puzzle game",
      "hello there world",
    ]) {
      const { parts } = shapeByRules(text);
      const names = new Set(parts.map((p) => p.name));
      expect(names.size).toBe(parts.length);
      for (const p of parts) for (const u of p.uses) expect(names, `${text}: ${u}`).toContain(u);
    }
  });

  it("keeps a tool with no server small, and its limits out of its features", () => {
    const form = shapeByRules(
      "A command line tool that sorts photos. It can undo what it did, and it never deletes anything. No server.",
    );
    expect(form.parts.map((p) => p.name)).not.toContain("File storage");
    expect(form.features.map((f) => f.name)).toEqual(["Undo what it did"]);
  });

  it("suggests files the idea calls for, and only those", () => {
    const app = picks(shapeByRules(CHORES));
    for (const p of ["docs/spec.md", "AGENTS.md", "docs/design-system.md", "docs/data-model.md"])
      expect(app).toContain(p);
    const cli = picks(
      shapeByRules("A command line tool that renames screenshots by what is in them"),
    );
    expect(cli).toContain("docs/commands.md");
    expect(cli).not.toContain("docs/design-system.md");
    expect(cli).not.toContain("docs/security.md");
  });

  it("asks what is open, and stops asking once it is answered", () => {
    const text = "Something to keep track of the books I lend";
    const before = shapeByRules(text);
    const asks = before.questions.map((q) => q.ask);
    expect(asks).toContain("Where will people use it?");
    expect(asks).toContain("Do people need an account?");
    const after = shapeByRules(text, [
      { ask: "Where will people use it?", answer: "On a phone" },
      { ask: "Do people need an account?", answer: "Yes, with an email" },
    ]);
    expect(after.parts.map((p) => p.name)).toEqual(
      expect.arrayContaining(["Phone app", "Sign-in"]),
    );
    expect(after.questions.map((q) => q.ask)).not.toContain("Where will people use it?");
    expect(after.questions.map((q) => q.ask)).not.toContain("Do people need an account?");
  });
});

describe("buildPrompt", () => {
  const form = shapeByRules(CHORES);

  it("asks for the picked files and no others", () => {
    const text = buildPrompt({ idea: CHORES, form, picked: ["docs/spec.md", "AGENTS.md"] });
    expect(text).toContain("### `docs/spec.md`");
    expect(text).toContain("### `AGENTS.md`");
    expect(text).not.toContain("docs/roadmap.md");
    expect(text).toContain("write the 2 docs");
    expect(text).toContain("CLAUDE.md");
  });

  it("asks for the rules taken up, each in its file", () => {
    const rules = [{ name: "No co-authors", text: "commit as the user alone", file: "AGENTS.md" }];
    const text = buildPrompt({ idea: CHORES, form: { ...form, rules }, picked: ["AGENTS.md"] });
    expect(text).toContain("## Write these down too");
    expect(text).toContain("- In `AGENTS.md`: commit as the user alone.");
    expect(buildPrompt({ idea: CHORES, form, picked: ["AGENTS.md"] })).not.toContain(
      "Write these down",
    );
  });

  it("moves a question from open to decided once answered", () => {
    const { ask } = form.questions[0]!;
    const open = buildPrompt({ idea: CHORES, form, picked: ["docs/spec.md"] });
    expect(open.split("## Ask me first")[1]).toContain(ask);
    const text = buildPrompt({
      idea: CHORES,
      form,
      picked: ["docs/spec.md"],
      answers: [{ ask, answer: "Reminders" }],
    });
    expect(text.split("## What I've decided")[1]!.split("##")[0]).toContain(`${ask} Reminders`);
    expect(text.split("## Ask me first")[1]).not.toContain(ask);
  });

  it("keeps the idea quoted, whatever is in it", () => {
    const idea = "First line\n\n## A heading\n```\ncode";
    const text = buildPrompt({ idea, form, picked: ["docs/spec.md"] });
    expect(text).toContain("> First line\n>\n> ## A heading\n> ```\n> code");
  });

  it("wraps outlines so a diagram inside doesn't end them", () => {
    const text = buildPrompt({ idea: CHORES, form, picked: ["docs/architecture.md"] });
    expect(text.match(/^````(markdown)?$/gm)).toHaveLength(2);
    expect(text).toContain("write the doc listed");
  });
});

describe("the outlines", () => {
  let root: string;
  let result: ScanResult;
  /** What an agent would fill the braces with. */
  const FILL: [RegExp, string][] = [
    [/\{Feature name\}/g, "Swap turns"],
    [/\{Part\}/g, "Phone app"],
    [/\{Another part\}/g, "Server"],
    [/\{Button\}/g, "Chore card"],
    [/\{token\}/g, "ink"],
    [/\{#1a1a1a\}/g, "#1a1a1a"],
    [/\{2026-01-31\}/g, "2026-01-31"],
    [/\{What was chosen\}/g, "Use SQLite"],
    [/\{Name\}/g, "One household"],
    [/\{Next name\}/g, "Reminders"],
    [/\{Something you can see working or not\}/g, "Both people are told about a swap"],
    [/\{[^{}]+\}/g, "Words about this project."],
  ];

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "forma-idea-"));
    await mkdir(path.join(root, "docs"));
    for (const f of FILES) {
      const body = f.shape
        ? FILL.reduce((t, [re, to]) => t.replace(re, to), f.shape)
        : `# ${path.basename(f.path, ".md")}\n\nWords about this project.\n`;
      await writeFile(path.join(root, f.path), body + "\n");
    }
    result = await scan(root);
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  const has = (type: string, name: RegExp) =>
    result.model.entities.some((e) => e.type === type && name.test(e.name));

  it("are read as the kinds of doc they are meant to be", () => {
    for (const f of FILES.filter((x) => x.shape || x.kind !== "other"))
      expect(result.docs.find((d) => d.path === f.path)?.classification.kind, f.path).toBe(f.kind);
  });

  it("are drawn: features, parts and their arrows, milestones, decisions", () => {
    expect(has("feature", /swap turns/i)).toBe(true);
    expect(has("requirement", /told about a swap/i)).toBe(true);
    expect(has("component", /phone app/i)).toBe(true);
    expect(has("component", /server/i)).toBe(true);
    expect(has("milestone", /one household/i)).toBe(true);
    expect(has("task", /words about/i)).toBe(true);
    expect(has("ui-component", /chore card/i)).toBe(true);
    expect(has("decision", /sqlite/i)).toBe(true);
    const id = (n: RegExp) => result.model.entities.find((e) => n.test(e.name))!.id;
    expect(result.model.relations).toContainEqual(
      expect.objectContaining({
        source: id(/phone app/i),
        target: id(/^server/i),
        type: "depends_on",
      }),
    );
  });
});

describe("checkForm", () => {
  const good = {
    name: "Fairshare",
    summary: "Splits chores fairly between roommates.",
    features: [{ name: "Swap turns", what: "Trade a chore." }],
    parts: [
      { name: "Phone app", what: "What people use.", uses: ["server", "Phone app", "Ghost"] },
      { name: "Server", what: "Keeps turns fair.", uses: [] },
    ],
    questions: [{ ask: "One household or many?", why: "It changes the data.", options: ["One"] }],
    files: [
      { path: "docs/spec.md", why: "The turn rules.", covers: ["How a chore passes on"] },
      { path: "docs/fairness.md", why: "How turns are counted.", covers: ["Skipped turns"] },
      { path: "../../etc/passwd.md", why: "x", covers: [] },
      { path: "/abs.md", why: "x", covers: [] },
      { path: "docs/run.sh", why: "x", covers: [] },
    ],
  };

  it("keeps real connections and safe paths", () => {
    const form = checkForm(good, CHORES, []);
    expect(form.parts[0]!.uses).toEqual(["Server"]);
    const paths = form.files.map((f) => f.path);
    expect(paths).toContain("docs/fairness.md");
    expect(paths.some((p) => /passwd|abs|run/.test(p))).toBe(false);
  });

  it("uses the model's points and Forma's outline", () => {
    const spec = checkForm(good, CHORES, []).files.find((f) => f.path === "docs/spec.md")!;
    expect(spec.covers).toEqual(["How a chore passes on"]);
    expect(spec.shape).toContain("- [ ]");
  });

  it("refuses an answer with nothing in it", () => {
    expect(() => checkForm({ summary: "x" }, CHORES, [])).toThrow();
    expect(() => checkForm("no", CHORES, [])).toThrow();
  });
});

const QUERY: IdeaQuery = {
  text: CHORES,
  answers: [{ ask: "Who is it for?", answer: "My flat" }],
  features: [
    { name: "Swap turns", what: "Trade a chore." },
    { name: "See who is behind", what: "" },
  ],
  parts: [{ name: "App", what: "It.", uses: ["Server"] }],
  question: "What should the first version leave out?",
  earlier: [{ question: "Is it simple?", answer: "Yes." }],
};

describe("suggestions", () => {
  it("offers what fits the idea, and nothing it already has", () => {
    const names = suggestByRules(CHORES, []).map((s) => s.name);
    expect(names).toContain("Choose when it reminds you");
    expect(names).toHaveLength(4);
    expect(
      suggestByRules(CHORES, [{ name: "choose when it reminds you", what: "" }]).map((s) => s.name),
    ).not.toContain("Choose when it reminds you");
    // Even an idea that names nothing gets some.
    expect(suggestByRules("something nice for me", []).length).toBeGreaterThan(2);
  });

  it("come with the form, from the model when it has any", () => {
    const base = {
      summary: "Splits chores.",
      features: [{ name: "swap turns", what: "Trade." }],
      parts: [{ name: "client app", what: "It." }],
    };
    const form = checkForm(
      {
        ...base,
        suggestions: [
          { name: "Swap Turns", what: "Already there.", why: "" },
          { name: "points for chores", what: "Count who did what.", why: "It settles arguments." },
          { do: "drop", name: "Swap turns", why: "Not here." },
        ],
      },
      CHORES,
      [],
    );
    expect(form.suggestions).toEqual([
      {
        do: "add",
        name: "Points for chores",
        what: "Count who did what.",
        why: "It settles arguments.",
      },
    ]);
    expect(form.parts[0]!.name).toBe("Client app");
    expect(checkForm(base, CHORES, []).suggestions).toHaveLength(4);
  });
});

describe("names", () => {
  it("are written as words, and what uses them still finds them", () => {
    const form = checkForm(
      {
        summary: "Walks.",
        features: [{ name: "start walk", what: "Begin." }],
        parts: [
          { name: "MobileApp", what: "It.", uses: ["LocationService", "GitHub", "WhatsApp"] },
          { name: "LocationService", what: "Where you are." },
          { name: "GitHub", what: "Code." },
          { name: "WhatsApp", what: "Messages." },
        ],
      },
      "an app for walks",
      [],
    );
    expect(form.parts.map((p) => p.name)).toEqual([
      "Mobile app",
      "Location service",
      "GitHub",
      "WhatsApp",
    ]);
    expect(form.parts[0]!.uses).toEqual(["Location service", "GitHub", "WhatsApp"]);
  });
});

describe("asking about an idea", () => {
  it("sends the idea as it is now, and what was asked before", () => {
    const text = askAbout(QUERY);
    for (const x of ["Fairshare", "My flat", "Swap turns: Trade", "uses Server", "Is it simple?"])
      expect(text).toContain(x);
    expect(text.trim().endsWith(QUERY.question)).toBe(true);
  });

  it("keeps only suggestions that can be made", () => {
    const turn = checkTurn(
      {
        answer: "Leave out **swapping**.",
        suggestions: [
          { do: "drop", name: "swap turns", why: "It needs two people." },
          { do: "drop", name: "Something else", why: "Not theirs." },
          { do: "add", name: "See who is behind", what: "Has it.", why: "" },
        ],
      },
      QUERY,
    );
    expect(turn.answer).toBe("Leave out swapping.");
    expect(turn.suggestions).toEqual([
      { do: "drop", name: "Swap turns", what: "Trade a chore.", why: "It needs two people." },
    ]);
    expect(() => checkTurn({ suggestions: [] }, QUERY)).toThrow();
  });

  it("puts a rule for the agent in one of the docs asked for, else in AGENTS.md", () => {
    const q = { ...QUERY, files: [{ path: "docs/spec.md", why: "" }] };
    const rule = (file: string) => ({
      do: "rule",
      file,
      name: `No co-authors in ${file}`,
      what: "Commit as the user alone.",
      why: "They are the only author.",
    });
    const turn = checkTurn(
      { answer: "Say it in AGENTS.md.", suggestions: [rule("./DOCS/SPEC.md"), rule("x.md")] },
      q,
    );
    expect(turn.suggestions.map((s) => s.file)).toEqual(["docs/spec.md", "AGENTS.md"]);
    expect(
      checkTurn({ answer: "So.", suggestions: [{ do: "rule", name: "Empty" }] }, q).suggestions,
    ).toEqual([]);
    const text = askAbout({ ...q, rules: [{ file: "AGENTS.md", text: "Commit alone." }] });
    expect(text).toContain("docs/spec.md");
    expect(text).toContain("- In AGENTS.md: Commit alone.");
  });

  it("settles an open question, or names the project, only as asked", () => {
    const q = { ...QUERY, open: [{ ask: "Who is it for first?", options: ["Just me"] }] };
    const turn = checkTurn(
      {
        answer: "Taking that as: just you.",
        suggestions: [
          { do: "answer", name: "who is it for first?", what: "Just me", why: "" },
          { do: "answer", name: "Where does it run?", what: "Phone", why: "Not open." },
          { do: "name", name: "Name", what: "Tidy", why: "" },
        ],
      },
      q,
    );
    expect(turn.suggestions).toEqual([
      { do: "answer", name: "Who is it for first?", what: "Just me", why: "" },
      { do: "name", name: "Name", what: "Tidy", why: "" },
    ]);
    expect(askAbout(q)).toContain("Still open:\n- Who is it for first? (perhaps: Just me)");
  });

  it("keeps a convention it said plainly when the model offered no rule", () => {
    const q = { ...QUERY, question: "make sure the agents dont cocommit" };
    expect(askAbout(q)).toContain("Commit as me alone");
    const plain = checkTurn({ answer: "So.", suggestions: [] }, q);
    expect(plain.suggestions.map((s) => s.name)).toEqual(["Commit as me alone"]);
    const own = checkTurn(
      {
        answer: "So.",
        suggestions: [{ do: "rule", file: "AGENTS.md", name: "No co-authors", what: "None." }],
      },
      q,
    );
    expect(own.suggestions.map((s) => s.name)).toEqual(["No co-authors"]);
  });

  it("answers how the agent works without a model, and nothing else", async () => {
    const pool = { pick: async () => ({ config: null }), spend: () => {} };
    const turn = await askIdea({ query: { ...QUERY, question: "never push, use pnpm" }, pool });
    expect(turn.by.provider).toBe("Forma");
    expect(turn.suggestions.map((s) => s.name)).toEqual(["Never push", "Package manager"]);
    expect(turn.answer).toContain("AGENTS.md");
  });

  it("says why when no model can answer", async () => {
    const pool = { pick: async () => ({ config: null }), spend: () => {} };
    await expect(askIdea({ query: QUERY, pool })).rejects.toThrow("No model is connected");
  });
});

describe("shapeIdea", () => {
  const model = (m: string): ReadyModel => ({
    provider: "custom",
    label: "Test",
    baseUrl: "x",
    model: m,
  });
  const answer = JSON.stringify({
    summary: "Splits chores.",
    features: [{ name: "Swap", what: "Trade." }],
    parts: [{ name: "App", what: "It." }],
  });
  const pool = (...models: string[]) => {
    const spent = new Set<string>();
    return {
      spent,
      pick: async () => {
        const m = models.find((x) => !spent.has(x)) ?? models[0];
        return { config: m ? model(m) : null };
      },
      spend: (c: ReadyModel) => void spent.add(c.model),
    };
  };
  const wait = async () => {};

  it("uses the model, and says which", async () => {
    const form = await shapeIdea({
      text: CHORES,
      pool: pool("a"),
      chat: async () => ({ content: answer, toolCalls: [] }),
    });
    expect(form.by).toEqual({ provider: "Test", model: "a" });
    expect(form.note).toBeUndefined();
  });

  it("uses rules with no model, with nothing to explain", async () => {
    const form = await shapeIdea({ text: CHORES, pool: pool() });
    expect(form.by).toBeNull();
    expect(form.note).toBeUndefined();
  });

  it("hands over when a model is used up", async () => {
    const form = await shapeIdea({
      text: CHORES,
      pool: pool("a", "b"),
      chat: async (c) => {
        if (c.model === "a") throw new ModelError("Used up.", 429, undefined, true);
        return { content: answer, toolCalls: [] };
      },
    });
    expect(form.by?.model).toBe("b");
  });

  it("falls back to rules, saying why, when none can answer", async () => {
    let asked = 0;
    const form = await shapeIdea({
      text: CHORES,
      wait,
      pool: pool("a"),
      chat: async () => (asked++, { content: "sorry", toolCalls: [] }),
    });
    expect(asked).toBe(2);
    expect(form.by).toBeNull();
    expect(form.note).toMatch(/couldn't be read/);
    expect(form.features.length).toBeGreaterThan(0);
  });

  it("waits out a short limit once", async () => {
    let asked = 0;
    const form = await shapeIdea({
      text: CHORES,
      wait,
      pool: pool("a"),
      chat: async () => {
        if (asked++ === 0) throw new ModelError("Slow down.", 429, 3);
        return { content: answer, toolCalls: [] };
      },
    });
    expect(form.by?.model).toBe("a");
  });
});

describe("first version and later", () => {
  it("keeps the first version apart in the prompt, and asks the roadmap to follow it", () => {
    const form = shapeByRules(CHORES);
    expect(form.features.length).toBeGreaterThan(1);
    const [first, ...rest] = form.features;
    const placed = { ...form, features: [first!, ...rest.map((f) => ({ ...f, later: true }))] };
    const text = buildPrompt({ idea: CHORES, form: placed, picked: ["docs/roadmap.md"] });
    const firstAt = text.indexOf("The first version does only this");
    const laterAt = text.indexOf("Later, once the first version works");
    expect(firstAt).toBeGreaterThan(0);
    expect(text.indexOf(first!.name, firstAt)).toBeLessThan(laterAt);
    expect(text.indexOf(rest[0]!.name, laterAt)).toBeGreaterThan(laterAt);
    expect(text).toContain("In `docs/roadmap.md`, the first milestone is the first version");
  });

  it("is one list, as before, while nothing is left for later", () => {
    const form = shapeByRules(CHORES);
    expect(buildPrompt({ idea: CHORES, form, picked: [] })).not.toContain("first version does");
  });
});
