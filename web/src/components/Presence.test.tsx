import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Presence } from "./Presence";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("Presence", () => {
  it("counts what is there from the start as entered, so a view doesn't arrive twice", () => {
    const html = renderToStaticMarkup(<Presence>{<aside>Details</aside>}</Presence>);
    expect(html).toContain("data-entered");
    expect(html).not.toContain("data-leaving");
    expect(html).toContain("<aside>Details</aside>");
  });

  it("leaves nothing in the page when it has nothing to show", () => {
    expect(renderToStaticMarkup(<Presence>{null}</Presence>)).toBe("");
    expect(renderToStaticMarkup(<Presence>{false}</Presence>)).toBe("");
  });
});

describe("motion styles", () => {
  it("gives everything that slides in a way out", () => {
    const start = css.match(/@starting-style \{[\s\S]*?\n {0,2}\}/g)!.join("\n");
    for (const name of ["panel", "tl-details", "inspector", "feature-tour", "tour-start", "banner"])
      if (start.includes(`.${name}`))
        expect(css, name).toMatch(new RegExp(`\\[data-leaving\\] > [^{]*\\.${name}\\b`));
    expect(start).toContain(".panel");
    expect(start).toContain(".inspector");
  });

  it("switches all of it off for people who ask for less motion", () => {
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{\s*animation: none !important;\s*transition: none !important;/,
    );
  });
});
