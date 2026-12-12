import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { scan } from "../../src/scan";
import {
  closeUpLayout,
  firstParagraph,
  neighbors,
  partGroups,
  plainText,
  quoteFrom,
  startingPart,
} from "./closeUp";
import { indexModel, type ModelIndex } from "./model";

let ix: ModelIndex;

beforeAll(async () => {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../test/fixtures/medium",
  );
  ix = indexModel((await scan(root)).model);
});

const names = (list: { entity: { name: string } }[]) => list.map((n) => n.entity.name);

describe("close-up of a part", () => {
  it("finds what uses a part and what it uses, one step each way", () => {
    const { users, uses } = neighbors(ix, "component:api-server");
    expect(names(users)).toContain("Web app");
    expect(names(users)).toContain("Authentication");
    expect(names(uses)).toEqual(expect.arrayContaining(["Database", "Job queue"]));
    expect(names(uses)).not.toContain("Mailer");
  });

  it("lists the most connected parts first and starts from the busiest component", () => {
    const groups = partGroups(ix);
    for (const g of groups) {
      const links = g.parts.map((p) => p.links);
      expect(links).toEqual([...links].sort((a, b) => b - a));
    }
    expect(startingPart(groups)?.name).toBe("API server");
    expect(startingPart([])).toBeNull();
  });
});

describe("closeUpLayout", () => {
  it("keeps the card still and every row inside, however many there are", () => {
    for (const height of [480, 518, 800]) {
      const at = (users: number, uses: number) =>
        closeUpLayout({ width: 880, height, users, uses });
      const busy = at(40, 12);
      expect(busy.card).toEqual(at(0, 1).card);
      for (const c of [busy.users, busy.uses]) {
        expect(c.rowYs).toHaveLength(busy.rows);
        expect(c.top).toBeGreaterThanOrEqual(0);
        expect(c.rowYs.at(-1)! + 52).toBeLessThanOrEqual(height);
      }
    }
  });

  it("leaves room for arrows between the columns and the card", () => {
    for (const width of [640, 880, 1120]) {
      const { users, card, uses } = closeUpLayout({ width, height: 520, users: 3, uses: 3 });
      expect(users.x).toBeGreaterThanOrEqual(0);
      expect(card.x - (users.x + users.width)).toBeGreaterThan(30);
      expect(uses.x + uses.width).toBeLessThanOrEqual(width);
    }
  });
});

describe("plainText", () => {
  it("reads Markdown as words", () => {
    expect(plainText("- [ ] The **API** calls [the queue](a.md#q) with `POST`")).toBe(
      "The API calls the queue with POST",
    );
    expect(plainText("| Part | Use |\n| --- | --- |\n| API | Jobs |")).toBe("Part, Use API, Jobs");
  });
});

describe("firstParagraph", () => {
  it("skips the heading and any diagram", () => {
    expect(
      firstParagraph("## API\n```mermaid\na --> b\n```\nServes the *app*.\nOver HTTP.\n\nMore."),
    ).toBe("Serves the *app*. Over HTTP.");
    expect(firstParagraph("## API\n\n### Auth\nTokens.")).toBe("Tokens.");
    expect(firstParagraph("# API")).toBe("");
  });
});

describe("quoteFrom", () => {
  const doc = "# App\nIntro.\n\n## API\n\nServes jobs.\n\n## Empty\n## Last";
  it("quotes the lines, or what a lone heading introduces", () => {
    expect(quoteFrom(doc, 6, 6)).toBe("Serves jobs.");
    expect(quoteFrom(doc, 4, 4)).toBe("Serves jobs.");
    expect(quoteFrom(doc, 8, 8)).toBe("");
  });
});
