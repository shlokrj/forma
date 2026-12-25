/** A small parser for Mermaid flowcharts: enough to read boxes and arrows. */

export interface MermaidNode {
  id: string;
  label: string;
}

export interface MermaidEdge {
  from: string;
  to: string;
  label: string | null;
  /** false for plain lines (---), which have no direction. */
  directed: boolean;
}

export interface MermaidFlowchart {
  nodes: MermaidNode[];
  edges: MermaidEdge[];
}

const HEADER = /^(flowchart|graph)\b/i;
const SKIP =
  /^(subgraph|end\b|classDef|class\s|style\s|linkStyle|click\s|direction\s|%%|accTitle|accDescr)/;

// Shapes, longest openers first so "([" wins over "(".
const SHAPES: [string, string][] = [
  ["(((", ")))"],
  ["([", "])"],
  ["[[", "]]"],
  ["[(", ")]"],
  ["((", "))"],
  ["{{", "}}"],
  ["[/", "/]"],
  ["[\\", "\\]"],
  ["[/", "\\]"],
  ["[\\", "/]"],
  ["[", "]"],
  ["(", ")"],
  ["{", "}"],
  [">", "]"],
];

// Arrows: -->, --->, ==>, -.->, ---, ===, <-->, --o, --x, and "-- text -->" forms.
const ARROW =
  /\s*(<)?(-{2,}|={2,}|-\.+-)(?:\s+[^-=|>]+?\s+(?:-{2,}|={2,}|-\.+-))?([>ox])?(?:\|([^|]*)\|)?\s*/g;

function cleanLabel(raw: string): string {
  return (
    raw
      .trim()
      .replace(/^"(.*)"$/s, "$1")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/#quot;/g, '"')
      // Step markers drawn into a label: "② Train" is the step called "Train".
      .replace(/^\s*[\u2460-\u2473\u24F5-\u24FE\u2776-\u2793]\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function parseNode(spec: string): MermaidNode | null {
  const s = spec.trim().replace(/:::[\w-]+$/, "");
  const m = s.match(/^([A-Za-z0-9_][\w.-]*)\s*([\s\S]*)$/);
  if (!m) return null;
  const id = m[1]!;
  const rest = m[2]!.trim();
  if (!rest) return { id, label: id };
  for (const [open, close] of SHAPES) {
    if (
      rest.startsWith(open) &&
      rest.endsWith(close) &&
      rest.length >= open.length + close.length
    ) {
      return { id, label: cleanLabel(rest.slice(open.length, rest.length - close.length)) || id };
    }
  }
  return { id, label: id };
}

/**
 * The line with what is inside brackets and quotes blanked out, at the same length, so an arrow
 * written inside a label ("forma idea --start") is not read as one.
 */
function outsideLabels(line: string): string {
  let depth = 0;
  let quoted = false;
  let out = "";
  for (const ch of line) {
    const inside = quoted || depth > 0;
    if (ch === '"') quoted = !quoted;
    else if (!quoted && "[({".includes(ch)) depth++;
    else if (!quoted && "])}".includes(ch)) depth = Math.max(0, depth - 1);
    out += inside && ch !== '"' && !"])}".includes(ch) ? "_" : ch;
  }
  return out;
}

/** Split on `&` outside brackets and quotes. */
function splitAmp(group: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const ch of group) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && "[({".includes(ch)) depth++;
    else if (!quoted && "])}".includes(ch)) depth--;
    if (ch === "&" && depth === 0 && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Parse a flowchart. Returns null for other diagram types. */
export function parseMermaidFlowchart(source: string): MermaidFlowchart | null {
  const lines = source
    .split(/\r?\n/)
    .flatMap((l) => l.split(";"))
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines[0] || !HEADER.test(lines[0])) return null;

  const nodes = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];
  const addNode = (n: MermaidNode) => {
    const existing = nodes.get(n.id);
    // Keep the first explicit label; a bare id later on doesn't overwrite it.
    if (!existing || (existing.label === existing.id && n.label !== n.id)) nodes.set(n.id, n);
  };

  for (const line of lines.slice(1)) {
    if (SKIP.test(line)) continue;
    const parts: {
      group: string;
      arrow?: { label: string | null; directed: boolean; both: boolean };
    }[] = [];
    let last = 0;
    const bare = outsideLabels(line);
    ARROW.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ARROW.exec(bare))) {
      // Same length as the line, so the label is read from the line itself.
      const pipe = m[4] === undefined ? -1 : m.index + m[0].indexOf("|") + 1;
      const label = pipe < 0 ? null : cleanLabel(line.slice(pipe, pipe + m[4]!.length)) || null;
      parts.push({
        group: line.slice(last, m.index),
        arrow: { label, directed: m[3] === ">", both: m[1] === "<" },
      });
      last = m.index + m[0].length;
    }
    parts.push({ group: line.slice(last) });

    const groups = parts.map((p) =>
      splitAmp(p.group)
        .map(parseNode)
        .filter((n): n is MermaidNode => !!n),
    );
    groups.flat().forEach(addNode);
    for (let i = 0; i < parts.length - 1; i++) {
      const arrow = parts[i]!.arrow!;
      for (const a of groups[i] ?? [])
        for (const b of groups[i + 1] ?? []) {
          edges.push({ from: a.id, to: b.id, label: arrow.label, directed: arrow.directed });
          if (arrow.both) edges.push({ from: b.id, to: a.id, label: arrow.label, directed: true });
        }
    }
  }
  return { nodes: [...nodes.values()], edges };
}
