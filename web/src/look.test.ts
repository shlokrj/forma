import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lookOf, themeOf } from "./look";
import { SWATCHES } from "./kinds";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
/** The custom properties a rule sets, by the selector it starts with. */
const tokens = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  const rule = css.slice(at, css.indexOf("\n}", at));
  return new Set([...rule.matchAll(/^ {2}(--[\w-]+):/gm)].map((m) => m[1]!));
};

describe("the theme", () => {
  it("follows the computer until one is chosen", () => {
    expect(themeOf("system", true)).toBe("dark");
    expect(themeOf("system", false)).toBe("light");
    expect(themeOf("light", true)).toBe("light");
    expect(themeOf("dark", false)).toBe("dark");
    // Festive is dressed on top of dark, so every dark rule holds for it.
    expect(themeOf("festive", false)).toBe("dark");
  });

  it("is festive from December 1 to January 15 until something is chosen", () => {
    const on = (m: number, d: number) => new Date(2026, m, d);
    expect(lookOf(null, on(10, 30))).toBe("system");
    expect(lookOf(null, on(11, 1))).toBe("festive");
    expect(lookOf(null, on(11, 31))).toBe("festive");
    expect(lookOf(null, on(0, 15))).toBe("festive");
    expect(lookOf(null, on(0, 16))).toBe("system");
    // A choice holds through the season, System included.
    expect(lookOf("system", on(11, 20))).toBe("system");
    expect(lookOf("light", on(11, 20))).toBe("light");
    expect(lookOf("festive", on(5, 1))).toBe("festive");
    expect(lookOf("nonsense", on(11, 20))).toBe("festive");
  });

  it("only changes colors the light page has", () => {
    const light = tokens(":root");
    for (const theme of [':root[data-theme="dark"]', ":root[data-festive]"]) {
      const unknown = [...tokens(theme)].filter((t) => !light.has(t));
      expect(unknown, theme).toEqual([]);
    }
  });

  it("has every swatch, with a dark tint of its own", () => {
    const light = tokens(":root");
    const dark = tokens(':root[data-theme="dark"]');
    for (const s of Object.keys(SWATCHES)) {
      expect(light).toContain(`--${s}`);
      expect(light).toContain(`--${s}-deep`);
      expect(dark).toContain(`--${s}`);
    }
  });
});
