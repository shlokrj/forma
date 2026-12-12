import { describe, expect, it } from "vitest";
import { rest, span } from "./scroll";
import { connect, fitMap, NODE, SHEETS } from "./sheets";

describe("scroll scenes", () => {
  it("eases from 0 to 1 over its stretch and holds outside it", () => {
    expect([span(0.1, 0.25, 0.75), span(0.5, 0.25, 0.75), span(0.9, 0.25, 0.75)]).toEqual([
      0, 0.5, 1,
    ]);
  });

  it("rests on each step and still passes through all of them in order", () => {
    expect([rest(0), rest(0.2), rest(1), rest(1.2), rest(5)]).toEqual([0, 0, 1, 1, 5]);
    expect(rest(1.5)).toBe(1.5);
  });
});

describe("the sheets that become a map", () => {
  it("only use parts that are there", () => {
    const names = new Set(SHEETS.map((s) => s.name));
    for (const s of SHEETS) for (const u of s.uses) expect(names.has(u)).toBe(true);
  });

  it("never land on each other, on a phone or not", () => {
    for (const at of ["map", "phone"] as const)
      for (const a of SHEETS)
        for (const b of SHEETS)
          if (a !== b)
            expect(
              Math.abs(a[at][0] - b[at][0]) >= NODE[at].w + 8 ||
                Math.abs(a[at][1] - b[at][1]) >= NODE[at].h + 8,
            ).toBe(true);
  });

  it("keep clear of the words above them in a short window", () => {
    for (const [w, h] of [
      [390, 844],
      [390, 700],
      [360, 620],
    ] as const) {
      const { scale, down } = fitMap(w, h, true);
      expect(h / 2 + down - (204 + NODE.phone.h / 2) * scale).toBeGreaterThanOrEqual(249);
      expect(h / 2 + down + (102 + NODE.phone.h / 2) * scale).toBeLessThanOrEqual(h);
    }
  });

  it("joins cards side to side, or top to bottom when one is under the other", () => {
    expect(connect([0, 0], [250, 0], { w: 176, h: 72 })).toMatch(/^M88,0 C.* 162,0$/);
    expect(connect([0, 0], [0, 120], { w: 176, h: 72 })).toMatch(/^M0,36 C.* 0,84$/);
  });
});
