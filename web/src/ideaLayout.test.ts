import { describe, expect, it } from "vitest";
import { layoutParts, PART_H, PART_W, wrapName } from "./ideaLayout";

const part = (name: string, ...uses: string[]) => ({ name, what: "", uses });

describe("layoutParts", () => {
  const { nodes, arrows, w, h } = layoutParts([
    part("Phone app", "Server"),
    part("Server", "Database", "Sign-in"),
    part("Database"),
    part("Sign-in", "Database"),
    part("Alone"),
  ]);
  const at = (name: string) => nodes.find((n) => n.part.name === name)!;

  it("runs left to right along what uses what", () => {
    expect(at("Phone app").col).toBeLessThan(at("Server").col);
    expect(at("Server").col).toBeLessThan(at("Sign-in").col);
    expect(arrows).toHaveLength(4);
  });

  it("keeps every card inside the drawing, none on top of another", () => {
    for (const a of nodes) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.x + PART_W).toBeLessThanOrEqual(w);
      expect(a.y + PART_H).toBeLessThanOrEqual(h);
      for (const b of nodes)
        if (a !== b)
          expect(Math.abs(a.x - b.x) >= PART_W || Math.abs(a.y - b.y) >= PART_H).toBe(true);
    }
  });

  it("copes with a circle, and with a part that isn't there", () => {
    const r = layoutParts([part("A", "B", "Ghost"), part("B", "A")]);
    expect(r.nodes).toHaveLength(2);
    expect(r.arrows).toHaveLength(2);
    expect(r.arrows.every((a) => !a.d.includes("NaN"))).toBe(true);
  });
});

describe("wrapName", () => {
  it("uses three lines at most and breaks between words", () => {
    expect(wrapName("Server")).toEqual(["Server"]);
    expect(wrapName("Command line tool")).toEqual(["Command line", "tool"]);
    expect(wrapName("Photo recognition service")).toEqual(["Photo", "recognition", "service"]);
    expect(wrapName("A very long name for one small part of it")).toHaveLength(3);
    expect(wrapName("LocationService")).toEqual(["Location", "Service"]);
    expect(wrapName("Supercalifragilisticexpialidocious")).toHaveLength(1);
  });
});
