import type { DesignToken, Entity, SourceAnchor } from "./api";

/** One piece of UI described in a doc, ready to sketch. */
export type UiElement = { anchor: SourceAnchor | null; text: string } & (
  | { kind: "heading"; label: string }
  | { kind: "text"; label: string }
  | { kind: "input"; label: string; input: "text" | "email" | "password" | "search" | "number" }
  | { kind: "textarea"; label: string }
  | { kind: "select"; label: string }
  | { kind: "checkbox"; label: string }
  | { kind: "toggle"; label: string }
  | { kind: "button"; label: string; variant: "primary" | "secondary" }
  | { kind: "link"; label: string }
  | { kind: "image"; label: string }
  | { kind: "tabs"; labels: string[] }
  /** Described, but not something Forma knows how to draw. */
  | { kind: "note" }
);

const QUOTED = /["“'‘]([^"”'’]+)["”'’]/;
const quoted = (s: string) => s.match(QUOTED)?.[1]?.trim();
/** Text after "Key:" with quotes and trailing punctuation removed. */
const afterColon = (s: string) => {
  const i = s.indexOf(":");
  if (i < 0) return undefined;
  return (
    s
      .slice(i + 1)
      .trim()
      .replace(/^["“']|["”'.]$/g, "")
      .trim() || undefined
  );
};
const strip = (s: string) => s.replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
const sentence = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** "Email address field" → "Email address". */
const labelBefore = (s: string, word: RegExp) =>
  sentence(
    s
      .replace(word, "")
      .replace(/^(an?|the)\s+/i, "")
      .replace(/[:.]$/, "")
      .trim(),
  );

/** Read one described line, such as `Primary button: "Sign in"` or `Password field`. */
export function parseUiLine(raw: string, anchor: SourceAnchor | null = null): UiElement {
  const text = strip(raw);
  const base = { anchor, text };
  const lower = text.toLowerCase();
  const label = (fallback: string) => quoted(text) ?? afterColon(text) ?? fallback;

  // A long sentence without a quoted label describes behaviour, not a control.
  if (text.split(" ").length > 6 && !QUOTED.test(text) && !text.includes(":"))
    return { ...base, kind: "note" };
  if (/^(heading|title|headline)\b/.test(lower))
    return { ...base, kind: "heading", label: label("Heading") };
  if (/^(tabs?)\b\s*:/.test(lower)) {
    const list = afterColon(text) ?? "";
    const labels = list
      .split(/,|\band\b|\//)
      .map((l) => l.replace(/["“”']/g, "").trim())
      .filter(Boolean);
    if (labels.length) return { ...base, kind: "tabs", labels };
  }
  if (/\bbutton\b/.test(lower)) {
    const variant = /\b(secondary|outline|ghost|cancel)\b/.test(lower) ? "secondary" : "primary";
    const fallback = labelBefore(text, /\b(primary|secondary)?\s*button\b.*$/i) || "Button";
    return { ...base, kind: "button", variant, label: label(fallback) };
  }
  if (/^link\b|\blink\b\s*:/.test(lower)) return { ...base, kind: "link", label: label("Link") };
  if (/\b(checkbox|check box)\b/.test(lower))
    return {
      ...base,
      kind: "checkbox",
      label: label(labelBefore(text, /\b(checkbox|check box)\b/i) || "Option"),
    };
  if (/\b(toggle|switch)\b/.test(lower))
    return {
      ...base,
      kind: "toggle",
      label: label(labelBefore(text, /\b(toggle|switch)\b/i) || "Setting"),
    };
  if (/\b(dropdown|select|picker)\b/.test(lower))
    return {
      ...base,
      kind: "select",
      label: label(labelBefore(text, /\b(dropdown|select|picker)\b/i) || "Choose"),
    };
  if (/\b(text ?area|multi-?line)\b/.test(lower))
    return {
      ...base,
      kind: "textarea",
      label: label(labelBefore(text, /\b(text ?area|multi-?line( field| input)?)\b/i) || "Text"),
    };
  if (/\b(field|input|text ?box|search box)\b/.test(lower)) {
    const input = /password/.test(lower)
      ? "password"
      : /e-?mail/.test(lower)
        ? "email"
        : /search/.test(lower)
          ? "search"
          : /\b(number|amount|quantity|count)\b/.test(lower)
            ? "number"
            : "text";
    return {
      ...base,
      kind: "input",
      input,
      label: label(labelBefore(text, /\b(field|input|text ?box|search box)\b.*$/i) || "Field"),
    };
  }
  if (/^(image|logo|avatar|illustration|icon|photo|picture)\b/.test(lower))
    return { ...base, kind: "image", label: label(sentence(lower.split(/[\s:]/)[0]!)) };
  if (/^(text|label|caption|subtitle|subheading|body|copy|message)\b\s*:/.test(lower))
    return { ...base, kind: "text", label: label("") };
  return { ...base, kind: "note" };
}

/** Variant names from a description like "Primary and secondary variants". */
export function variantsIn(description: string): string[] {
  const m = description.match(/([\w ,-]+?)\s+variants?\b/i);
  if (!m) return [];
  return m[1]!
    .split(/,|\band\b|\bor\b/)
    .map((v) => v.trim().split(/\s+/).pop() ?? "")
    .filter(Boolean)
    .map(sentence);
}

/** Primitive components that can be drawn from their name alone. */
function fromName(e: Entity, description: string): UiElement[] {
  const name = e.name.toLowerCase();
  const variants = variantsIn(description);
  const base = { anchor: e.sources[0]?.anchor ?? null, text: e.name };
  if (/\bbutton\b/.test(name)) {
    const list = variants.length ? variants : ["Primary"];
    return list.map((v) => ({
      ...base,
      kind: "button",
      label: v,
      variant: /secondary|outline|ghost/i.test(v) ? "secondary" : "primary",
    }));
  }
  if (/\b(input|text field|field)\b/.test(name))
    return [{ ...base, kind: "input", input: "text", label: e.name }];
  if (/\bcheckbox\b/.test(name)) return [{ ...base, kind: "checkbox", label: e.name }];
  if (/\b(toggle|switch)\b/.test(name)) return [{ ...base, kind: "toggle", label: e.name }];
  if (/\b(select|dropdown)\b/.test(name)) return [{ ...base, kind: "select", label: e.name }];
  if (/\btabs\b/.test(name))
    return [
      { ...base, kind: "tabs", labels: variants.length ? variants : ["One", "Two", "Three"] },
    ];
  return [];
}

export interface UiSketch {
  elements: UiElement[];
  /** True when at least one element can be drawn. */
  drawable: boolean;
  /** Drawn from the bullet points, or from the component's name and description. */
  from: "lines" | "name";
}

/** Turn a UI component's description into elements to sketch. */
export function sketchOf(e: Entity): UiSketch {
  const fromItems = e.items.map((i) => parseUiLine(i.text, i.anchor));
  const drawn = fromItems.filter((x) => x.kind !== "note");
  const elements = drawn.length
    ? fromItems
    : [...fromName(e, e.attrs.description ?? ""), ...fromItems];
  return {
    elements,
    drawable: elements.some((x) => x.kind !== "note"),
    from: drawn.length ? "lines" : "name",
  };
}

export interface PreviewTheme {
  primary?: string;
  radius?: string;
  font?: string;
  /** Tokens that the theme took values from. */
  used: DesignToken[];
}

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(.+\)|hsla?\(.+\)|oklch\(.+\))$/i;
const LENGTH = /^\d+(\.\d+)?(px|rem|em)$/;

/** Pick the preview's accent color, corner radius and font from the design tokens. */
export function themeFrom(tokens: DesignToken[]): PreviewTheme {
  const used: DesignToken[] = [];
  const pick = (test: (t: DesignToken) => boolean) => {
    const t = tokens.find(test);
    if (t) used.push(t);
    return t?.value;
  };
  const primary = pick((t) => /primary|brand|accent/i.test(t.name) && COLOR.test(t.value));
  const radius = pick((t) => /radius|corner|rounded/i.test(t.name) && LENGTH.test(t.value));
  const font = pick(
    (t) =>
      /font|family|typeface/i.test(t.name) &&
      /^[\w\s,"'-]+$/.test(t.value) &&
      !LENGTH.test(t.value),
  );
  return { primary, radius, font, used };
}
