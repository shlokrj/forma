import { describe, expect, it } from "vitest";
import type { Entity } from "./api";
import { parseUiLine, sketchOf, themeFrom, variantsIn } from "./uiSpec";

const parse = (s: string) => {
  const { anchor: _a, text: _t, ...rest } = parseUiLine(s);
  return rest;
};

describe("parseUiLine", () => {
  it("reads the login form from the medium fixture", () => {
    expect(
      [
        'Heading: "Welcome back"',
        "Email address field",
        "Password field",
        'Primary button: "Sign in"',
        'Link: "Forgot password?"',
      ].map(parse),
    ).toEqual([
      { kind: "heading", label: "Welcome back" },
      { kind: "input", input: "email", label: "Email address" },
      { kind: "input", input: "password", label: "Password" },
      { kind: "button", variant: "primary", label: "Sign in" },
      { kind: "link", label: "Forgot password?" },
    ]);
  });

  it("reads other common controls", () => {
    expect(parse("Secondary button: Cancel")).toEqual({
      kind: "button",
      variant: "secondary",
      label: "Cancel",
    });
    expect(parse("“Remember me” checkbox")).toEqual({ kind: "checkbox", label: "Remember me" });
    expect(parse("Country dropdown")).toEqual({ kind: "select", label: "Country" });
    expect(parse("Dark mode toggle")).toEqual({ kind: "toggle", label: "Dark mode" });
    expect(parse("Tabs: Overview, Activity and Settings")).toEqual({
      kind: "tabs",
      labels: ["Overview", "Activity", "Settings"],
    });
    expect(parse("Logo")).toEqual({ kind: "image", label: "Logo" });
    expect(parse("Search input")).toEqual({ kind: "input", input: "search", label: "Search" });
    expect(parse("A **Notes** textarea")).toEqual({ kind: "textarea", label: "Notes" });
  });

  it("keeps lines it cannot draw as notes", () => {
    expect(parse("Shows an error under the field when sign-in fails")).toEqual({ kind: "note" });
    expect(parse("Appears after 3 failed attempts")).toEqual({ kind: "note" });
  });
});

describe("variantsIn", () => {
  it("lists named variants", () => {
    expect(variantsIn("Primary and secondary variants. Uses `color.primary`.")).toEqual([
      "Primary",
      "Secondary",
    ]);
    expect(variantsIn("Comes in primary, ghost or danger variants")).toEqual([
      "Primary",
      "Ghost",
      "Danger",
    ]);
    expect(variantsIn("A plain button")).toEqual([]);
  });
});

const entity = (over: Partial<Entity>): Entity => ({
  id: "ui-component:x",
  type: "ui-component",
  name: "X",
  aliases: [],
  confidence: 1,
  sources: [{ anchor: { path: "ds.md", startLine: 3, endLine: 9 }, sectionId: "x", evidence: "" }],
  status: "unknown",
  attrs: {},
  facts: [],
  items: [],
  ...over,
});

describe("sketchOf", () => {
  it("draws primitives from their name and description when there are no bullets", () => {
    const s = sketchOf(
      entity({ name: "Button", attrs: { description: "Primary and secondary variants." } }),
    );
    expect(s.drawable).toBe(true);
    expect(s.from).toBe("name");
    expect(s.elements.map((e) => (e.kind === "button" ? [e.label, e.variant] : e.kind))).toEqual([
      ["Primary", "primary"],
      ["Secondary", "secondary"],
    ]);
  });

  it("is not drawable when nothing in the description is UI", () => {
    const s = sketchOf(
      entity({
        name: "Voice and tone",
        items: [{ text: "Be brief", anchor: { path: "ds.md", startLine: 4, endLine: 4 } }],
      }),
    );
    expect(s.drawable).toBe(false);
  });
});

describe("themeFrom", () => {
  it("takes the accent, radius and font from design tokens", () => {
    const a = { path: "ds.md", startLine: 7, endLine: 7 };
    const theme = themeFrom([
      { name: "color.primary", value: "#2f5bea", anchor: a },
      { name: "radius.default", value: "8px", anchor: a },
      { name: "font.body", value: "Inter", anchor: a },
      { name: "space.2", value: "8px", anchor: a },
    ]);
    expect(theme).toMatchObject({ primary: "#2f5bea", radius: "8px", font: "Inter" });
    expect(theme.used.map((t) => t.name)).toEqual(["color.primary", "radius.default", "font.body"]);
  });
});
