import { describe, expect, it } from "vitest";
import { onThisComputer } from "./api";

describe("onThisComputer", () => {
  it("knows this computer's addresses", () => {
    for (const host of ["localhost", "127.0.0.1", "127.0.1.5", "[::1]", "LOCALHOST"])
      expect(onThisComputer(host)).toBe(true);
  });

  it("takes anything else for a server, which can't open your folders", () => {
    for (const host of ["forma-xni2.onrender.com", "192.168.1.4", "localhost.example.com", ""])
      expect(onThisComputer(host)).toBe(false);
  });
});
