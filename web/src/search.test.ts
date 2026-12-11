import { describe, expect, it } from "vitest";
import { stepMatch } from "./search";

describe("stepping through search matches", () => {
  it("starts at the first going forward and the last going back", () => {
    expect(stepMatch(null, 3, 1)).toBe(0);
    expect(stepMatch(null, 3, -1)).toBe(2);
  });

  it("goes round at either end, as find in a browser does", () => {
    expect(stepMatch(0, 3, 1)).toBe(1);
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
  });

  it("has nowhere to go without matches", () => {
    expect(stepMatch(null, 0, 1)).toBeNull();
  });
});
