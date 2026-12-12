import { describe, expect, it } from "vitest";
import { stackLayout } from "./stackLayout";

const at = (open: number, size = { width: 1000, height: 700 }) =>
  stackLayout({ count: 7, open, ...size });

describe("stackLayout", () => {
  it("keeps the first and last plates still, and every one on screen", () => {
    for (let open = 0; open < 7; open++) {
      const { ys } = at(open);
      expect(ys[0]).toBeCloseTo(at(0).ys[0]!);
      expect(ys[6]).toBeCloseTo(at(0).ys[6]!);
      expect([...ys].sort((a, b) => a - b)).toEqual(ys);
      expect(ys[0]).toBeGreaterThan(0);
      expect(ys[6]).toBeLessThan(700);
    }
  });

  it("opens the most room above the open plate", () => {
    const { ys } = at(3);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]!);
    expect(gaps.indexOf(Math.max(...gaps))).toBe(2);
  });

  it("drops the names where there is no room, and handles one layer", () => {
    expect(at(0, { width: 390, height: 320 }).names).toBeNull();
    expect(stackLayout({ count: 1, open: 0, width: 900, height: 700 }).ys).toHaveLength(1);
  });
});
