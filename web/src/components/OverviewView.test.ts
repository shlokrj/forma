import { describe, expect, it } from "vitest";
import type { Entity } from "../api";
import { focusLinks, layoutFocus } from "./OverviewView";

const parts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    entity: { id: `component:p${i}`, name: `Part ${i}`, type: "component" } as Entity,
    dashed: false,
  }));

describe("the home page's focus map", () => {
  it("keeps one size and a few cards however big the architecture is", () => {
    const small = layoutFocus(parts(2), parts(1), false);
    const big = layoutFocus(parts(300), parts(120), false);
    expect([big.w, big.h]).toEqual([small.w, small.h]);
    expect(big.groups.map((g) => g.cards.length)).toEqual([4, 4]);
    expect(big.groups.map((g) => g.more?.n)).toEqual([296, 116]);
    expect(small.groups.map((g) => g.more)).toEqual([null, null]);
  });

  it("stacks above and below on a phone, two cards a row", () => {
    const l = layoutFocus(parts(6), parts(1), true);
    expect(l.vertical).toBe(true);
    const [above, below] = l.groups;
    expect(above!.cards).toHaveLength(2);
    expect(above!.more?.n).toBe(4);
    expect(above!.cards[0]!.y).toBeLessThan(l.mid.y);
    expect(below!.cards[0]!.y).toBeGreaterThan(l.mid.y);
    expect(l.w).toBeLessThan(400);
  });

  it("meets each side's arrows at one point, with one arrowhead into the middle card", () => {
    for (const narrow of [false, true]) {
      const l = layoutFocus(parts(3), parts(2), narrow);
      const links = focusLinks(l);
      const end = (d: string) =>
        d
          .split(/[ ,MLC]+/)
          .filter(Boolean)
          .slice(-2)
          .map(Number);
      // Three curves in and a stub to the card; a stub out of it and two curves.
      expect(links.filter((x) => x.stub)).toHaveLength(2);
      const ins = links.filter((x) => x.key.startsWith("in-") && !x.stub);
      expect(new Set(ins.map((x) => end(x.d).join()))).toHaveLength(1);
      // Arrowheads: the one into the middle card, and one on each card it uses.
      expect(links.filter((x) => x.arrow)).toHaveLength(3);
      // Every curve leaves and arrives level: its control points share their ends' cross axis.
      for (const x of links.filter((y) => !y.stub)) {
        const n = x.d
          .split(/[ ,MC]+/)
          .filter(Boolean)
          .map(Number);
        const across = narrow ? [0, 2, 4, 6] : [1, 3, 5, 7];
        expect(n[across[0]!]).toBeCloseTo(n[across[1]!]!);
        expect(n[across[2]!]).toBeCloseTo(n[across[3]!]!);
      }
    }
  });
});
