import { describe, expect, it } from "vitest";
import type { ScanPayload } from "../api";
import { sourceName } from "./TopBar";

const local = (root: string) => ({ source: { type: "local", root } }) as unknown as ScanPayload;

describe("sourceName", () => {
  it("names a folder by its last part", () => {
    expect(sourceName(local("/Users/me/code/forma"))).toEqual({
      name: "forma",
      detail: "/Users/me/code/forma",
    });
  });

  it("drops the commit from a folder unpacked from a GitHub download", () => {
    expect(sourceName(local("/tmp/surg-f-9da2d20f260b2d539cc5f7aa774694256399106e")).name).toBe(
      "surg-f",
    );
  });
});
