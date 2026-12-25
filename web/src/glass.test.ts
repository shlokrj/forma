import { describe, expect, it } from "vitest";
import { bend, boxDistance, lensMap } from "./glass";

describe("liquid glass", () => {
  it("bends most at the rim and not at all where the pane is flat", () => {
    expect(bend(0)).toBeGreaterThan(bend(0.5));
    expect(bend(0.5)).toBeGreaterThan(bend(0.9));
    expect(bend(1)).toBeCloseTo(0, 5);
  });

  it("measures inside a rounded box as negative", () => {
    expect(boxDistance(0, 0, 50, 20, 10)).toBe(-20);
    expect(boxDistance(60, 0, 50, 20, 10)).toBe(10);
  });

  it("leaves the middle of the pane as it is and looks inward at the rim", () => {
    const w = 200;
    const h = 60;
    const { data, scale } = lensMap(w, h, 20);
    const px = (x: number, y: number) => [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 2)];
    expect(scale).toBeGreaterThan(0);
    expect(px(100, 30)).toEqual([128, 128]);
    // On the left edge it looks right, on the top edge it looks down.
    expect(px(0, 30)[0]!).toBeGreaterThan(200);
    expect(px(100, 0)[1]!).toBeGreaterThan(200);
    expect(px(w - 1, 30)[0]!).toBeLessThan(56);
  });
});
