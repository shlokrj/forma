import { describe, expect, it } from "vitest";
import { ground } from "./ground.js";

const read = [
  "docs/architecture.md (30 lines), lines 19–22:\n19| ## Sessions\n20| \n21| - Sessions live in Postgres and expire after **7 days**.\n22| ",
  "docs/spec.md:23: | Session expiry    | 24 hours |",
];
const history = [
  "2 people made all 274 commits, from 2026-01-02 to 2026-03-01. Ranked by commits, most first:",
  "1. shlok (@shlokrj): 154 commits (56%), last on 2026-03-01, mostly in web/src, docs",
  "2. Mihir Kaushal (@mihirk): 120 commits (44%), last on 2026-02-20, mostly in locales",
  "- [commit 9da2d20] 2026-03-01 shlok (@shlokrj): fix the overlay (3 files)",
];
const people = [
  { name: "shlok", login: "shlokrj", commits: 154 },
  { name: "Mihir Kaushal", login: "mihirk", commits: 120 },
];
const check = (answer: string, texts = [...read, ...history]) =>
  ground(answer, { texts, people, isFile: (p) => p === "src/auth/session.ts" });

describe("ground", () => {
  it("keeps what was read, cited where it was read", () => {
    const a =
      "Sessions expire after 7 days [docs/architecture.md:21]. The spec says 24 hours [docs/spec.md:23].";
    expect(check(a)).toEqual({ text: a, left: 0, dropped: [] });
  });

  it("leaves out a citation to a line it never saw", () => {
    const g = check("Sessions expire after 7 days [docs/spec.md:5].");
    expect(g.left).toBe(1);
    expect(g.text).toBe("");
  });

  it("leaves out a citation to a line about something else", () => {
    expect(check("Uploads are virus-scanned [docs/architecture.md:21].").left).toBe(1);
  });

  it("drops a bad citation but keeps the sentence when another holds", () => {
    const g = check("Sessions expire after 7 days [docs/architecture.md:21] [docs/spec.md:5].");
    expect(g.text).toBe("Sessions expire after 7 days [docs/architecture.md:21].");
  });

  it("never reads a surname into a username", () => {
    const g = check("Shlok Rajan made 154 commits. Mihir Kaushal made 120.");
    expect(g.text).toBe("Mihir Kaushal made 120.");
    expect(g.dropped).toEqual(["Shlok Rajan made 154 commits."]);
  });

  it("leaves out numbers nothing gave", () => {
    expect(check("shlok made about 160 commits.").left).toBe(1);
    expect(check("shlok made 154 commits, 56% of them.").left).toBe(0);
  });

  it("keeps rankings to what the history ranks", () => {
    expect(check("Mihir Kaushal is the most active contributor.").left).toBe(1);
    expect(check("shlok made the most commits.").left).toBe(0);
    expect(check("Mihir Kaushal and shlok are the top contributors.").left).toBe(0);
    // A claim about one part isn't a ranking of the project.
    expect(check("Mihir Kaushal did most of the work in locales.").left).toBe(0);
  });

  it("leaves out commits, usernames, links and files nobody named", () => {
    expect(check("See [commit 1234abc] for it.").left).toBe(1);
    expect(check("See [commit 9da2d20] for it.").left).toBe(0);
    expect(check("Ask @priya about it.").left).toBe(1);
    expect(check("It is at https://example.com/docs.").left).toBe(1);
    expect(check("The session code is in src/auth/session.ts.").left).toBe(0);
    expect(check("The session code is in src/auth/sessions.ts.").left).toBe(1);
  });

  it("leaves out names and products the project never mentions", () => {
    expect(check("Sessions live in Redis.").left).toBe(1);
    expect(check("Sessions live in Postgres.").left).toBe(0);
  });

  it("takes out labels dressed as citations", () => {
    expect(check("shlok made 154 commits [history: shlokrj 154 commits].").text).toBe(
      "shlok made 154 commits.",
    );
  });

  it("keeps ordinary words and pairs of words", () => {
    const a =
      "Looking at the history, shlok made 154 commits. Both of them changed docs and/or code.";
    expect(check(a).left).toBe(0);
  });

  it("works through list items and leaves out code nobody read", () => {
    const g = check(
      "What they did:\n- shlok: 154 commits\n- Priya Shah: 12 commits\n\n```\nconst invented = true;\n```",
    );
    expect(g.text).toBe("What they did:\n- shlok: 154 commits");
    expect(g.left).toBe(2);
  });

  it("says nothing rather than only a lead-in", () => {
    expect(check("Here is what I found:\n- Priya Shah built it.").text).toBe("");
  });
});
