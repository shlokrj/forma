import type { Mermaid } from "mermaid";

let loading: Promise<Mermaid> | null = null;

/** Load mermaid on first use so docs without diagrams never download it. */
function loadMermaid(): Promise<Mermaid> {
  loading ??= Promise.all([import("mermaid"), document.fonts.ready]).then(([m]) => {
    const mermaid = m.default;
    mermaid.initialize({
      startOnLoad: false,
      // Diagrams come from repo docs: no scripts, no click handlers, sanitized labels.
      securityLevel: "strict",
      theme: "base",
      htmlLabels: true,
      fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
      themeVariables: {
        fontSize: "14px",
        primaryColor: "#ffffff",
        primaryBorderColor: "#3a4558",
        primaryTextColor: "#1b2333",
        secondaryColor: "#f5f7fa",
        tertiaryColor: "#edf0f4",
        lineColor: "#3a4558",
        textColor: "#1b2333",
        clusterBkg: "#f5f7fa",
        clusterBorder: "#c9d1dc",
        edgeLabelBackground: "#ffffff",
        noteBkgColor: "#fdf6c8",
        noteBorderColor: "#d8c46a",
        actorBkg: "#ffffff",
        actorBorder: "#3a4558",
        signalColor: "#3a4558",
      },
    });
    return mermaid;
  });
  return loading;
}

let counter = 0;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Render mermaid source to an SVG string. Renders run one at a time because
 * mermaid measures text in a shared scratch element.
 */
export function renderMermaid(code: string): Promise<string> {
  const run = async () => {
    const mermaid = await loadMermaid();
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
