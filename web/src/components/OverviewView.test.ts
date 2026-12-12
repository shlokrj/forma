import { describe, expect, it } from "vitest";
import type { Entity } from "../api";
import { layoutFocus } from "./OverviewView";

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
});
