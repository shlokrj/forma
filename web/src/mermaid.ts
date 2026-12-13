import type { Mermaid, MermaidConfig } from "mermaid";
import type { Theme } from "./look";

const PAPER = { light: "#ffffff", dark: "#1d1d20" };
const WASH = { light: "#f5f7fa", dark: "#27272b" };
const DEEPER = { light: "#edf0f4", dark: "#303036" };
const LINE = { light: "#3a4558", dark: "#a5a5b0" };
const WORDS = { light: "#1b2333", dark: "#f2f2f4" };

const config = (theme: Theme): MermaidConfig => ({
  startOnLoad: false,
  // Diagrams come from repo docs: no scripts, no click handlers, sanitized labels.
  securityLevel: "strict",
  theme: "base",
  htmlLabels: true,
  fontFamily: '"Figtree Variable", system-ui, sans-serif',
  themeVariables: {
    darkMode: theme === "dark",
    fontSize: "14px",
    background: PAPER[theme],
    primaryColor: PAPER[theme],
    primaryBorderColor: LINE[theme],
    primaryTextColor: WORDS[theme],
    secondaryColor: WASH[theme],
    tertiaryColor: DEEPER[theme],
    lineColor: LINE[theme],
    textColor: WORDS[theme],
    clusterBkg: WASH[theme],
    clusterBorder: theme === "dark" ? "#45454d" : "#c9d1dc",
    edgeLabelBackground: PAPER[theme],
    noteBkgColor: theme === "dark" ? "#3d3517" : "#fdf6c8",
    noteTextColor: WORDS[theme],
    noteBorderColor: theme === "dark" ? "#6e6030" : "#d8c46a",
    actorBkg: PAPER[theme],
    actorBorder: LINE[theme],
    signalColor: LINE[theme],
  },
});

let loading: Promise<Mermaid> | null = null;

/** Load mermaid on first use so docs without diagrams never download it. */
function loadMermaid(): Promise<Mermaid> {
  loading ??= Promise.all([import("mermaid"), document.fonts.ready]).then(([m]) => m.default);
  return loading;
}

let counter = 0;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Render mermaid source to an SVG string. Renders run one at a time because
 * mermaid measures text in a shared scratch element.
 */
export function renderMermaid(code: string, theme: Theme): Promise<string> {
  const run = async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize(config(theme));
    const id = `forma-mermaid-${++counter}`;
    try {
      const { svg } = await mermaid.render(id, code);
      return svg;
    } finally {
      // Mermaid leaves scratch nodes behind when a render fails.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
