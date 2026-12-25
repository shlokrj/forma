import { describe, expect, it } from "vitest";
import { parseMermaidFlowchart } from "./mermaid.js";

describe("parseMermaidFlowchart", () => {
  it("reads labelled nodes of every common shape and directed edges", () => {
    const chart = parseMermaidFlowchart(`flowchart LR
  web[Web app] --> api(API server)
  api --> db[(Postgres)]
  api --> queue([Job queue])
  queue --> mailer{{Mailer}}
  mailer -.-> logs>Logs]
`)!;
    expect(chart.nodes).toEqual([
      { id: "web", label: "Web app" },
      { id: "api", label: "API server" },
      { id: "db", label: "Postgres" },
      { id: "queue", label: "Job queue" },
      { id: "mailer", label: "Mailer" },
      { id: "logs", label: "Logs" },
    ]);
    expect(chart.edges.map((e) => `${e.from}>${e.to}`)).toEqual([
      "web>api",
      "api>db",
      "api>queue",
      "queue>mailer",
      "mailer>logs",
    ]);
  });

  it("drops step numbers drawn into labels", () => {
    const chart = parseMermaidFlowchart(`flowchart LR
  a["① Ingest video"] --> b["② Unity Catalog volume"]
`)!;
    expect(chart.nodes.map((n) => n.label)).toEqual(["Ingest video", "Unity Catalog volume"]);
  });

  it("handles chains, & groups, edge labels, undirected and two-way edges", () => {
    const chart = parseMermaidFlowchart(`graph TD
  A --> B --> C
  A & B --> D
  C -- writes --> E
  D -->|reads| E
  E --- F
  F <--> G
`)!;
    const edges = chart.edges.map((e) => [e.from, e.to, e.label, e.directed]);
    expect(edges).toEqual([
      ["A", "B", null, true],
      ["B", "C", null, true],
      ["A", "D", null, true],
      ["B", "D", null, true],
      ["C", "E", null, true],
      ["D", "E", "reads", true],
      ["E", "F", null, false],
      ["F", "G", null, true],
      ["G", "F", null, true],
    ]);
  });

  it("keeps the first explicit label and cleans html and quotes", () => {
    const chart = parseMermaidFlowchart(`flowchart LR
  a["Source<br/>GitHub repo"] --> b
  b[Parser] --> a
  c:::hot --> b
`)!;
    expect(chart.nodes).toEqual([
      { id: "a", label: "Source GitHub repo" },
      { id: "b", label: "Parser" },
      { id: "c", label: "c" },
    ]);
  });

  it("skips subgraphs, styles and comments", () => {
    const chart = parseMermaidFlowchart(`flowchart LR
  %% comment
  subgraph backend[Backend]
    api --> db
  end
  classDef hot fill:#f00
  style api fill:#fff
  click api "https://x"
`)!;
    expect(chart.nodes.map((n) => n.id)).toEqual(["api", "db"]);
    expect(chart.edges).toHaveLength(1);
  });

  it("leaves arrows written inside a label alone", () => {
    const chart = parseMermaidFlowchart(`flowchart LR
  T[forma idea --start] --> H[".forma/idea.json --> here"]
  H -- reads --> M(forma mcp)
  M -->|"answers (stdio)"| T
`)!;
    expect(chart.nodes).toEqual([
      { id: "T", label: "forma idea --start" },
      { id: "H", label: ".forma/idea.json --> here" },
      { id: "M", label: "forma mcp" },
    ]);
    expect(chart.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["T>H", "H>M", "M>T"]);
    expect(chart.edges[2]!.label).toBe("answers (stdio)");
  });

  it("returns null for other diagram types", () => {
    expect(parseMermaidFlowchart("sequenceDiagram\n  A->>B: hi")).toBeNull();
    expect(parseMermaidFlowchart("")).toBeNull();
  });
});
