import type { Entity } from "./api";
import type { Swatch } from "./kinds";
import { displayName, type ModelIndex } from "./model";

/**
 * The project as a stack of layers, top to bottom: what it does, what people see, the components
 * in the order they use each other, and the decisions underneath. Each layer explains itself in a
 * sentence or two, built only from what the docs say.
 */
export interface StackLayer {
  id: string;
  title: string;
  text: string;
  swatch: Swatch;
  entities: Entity[];
  /** Entities in other layers that this layer uses, decides or designs. */
  reaches: string[];
}

/** Component levels below the first are merged past this many, so the stack stays readable. */
const MAX_LEVELS = 4;

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A plain name for a level of components, the same in every project: the layer's text names the
 * parts themselves, so the title only says where the level sits.
 */
function levelTitle(i: number, count: number): string {
  if (count === 1) return "How it is built";
  if (i === 0) return "The main parts";
  if (i === count - 1) return "What it all rests on";
  return i === 1 ? "What they use" : "Further down";
}

export function projectStack(ix: ModelIndex): StackLayer[] {
  const of = (type: Entity["type"]) => ix.model.entities.filter((e) => e.type === type);
  const features = of("feature");
  const designs = of("ui-component");
  const components = of("component");
  const decisions = of("decision");
  const rels = ix.model.relations;
  const out = (id: string, type: string) =>
    rels.filter((r) => r.source === id && r.type === type).map((r) => r.target);
  const name = (id: string) => {
    const e = ix.byId.get(id);
    return e ? displayName(e) : id;
  };

  // A component sits one level below the deepest component that uses it.
  const compIds = new Set(components.map((c) => c.id));
  const level = new Map(components.map((c) => [c.id, 0]));
  const uses = rels.filter(
    (r) => r.type === "depends_on" && compIds.has(r.source) && compIds.has(r.target),
  );
  for (let pass = 0; pass < components.length; pass++) {
    let changed = false;
    for (const r of uses) {
      const next = Math.min(level.get(r.source)! + 1, MAX_LEVELS - 1);
      if (next > level.get(r.target)!) {
        level.set(r.target, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const layers: StackLayer[] = [];

  if (features.length) {
    const relied = [...new Set(features.flatMap((f) => out(f.id, "depends_on")))];
    layers.push({
      id: "features",
      title: "What it does",
      text:
        `${plural(features.length, "feature")}: ${list(features.map(displayName))}. ` +
        (relied.length
          ? `They rely on ${list(relied.map(name))}.`
          : "The docs don't say yet what they are built on."),
      swatch: "apricot",
      entities: features,
      reaches: [...relied, ...features.flatMap((f) => out(f.id, "designed_in"))],
    });
  }

  if (designs.length) {
    layers.push({
      id: "design",
      title: "What people see",
      text: `${list(designs.map(displayName))}, from the design docs: the parts of the interface the features are drawn with.`,
      swatch: "rose",
      entities: designs,
      reaches: [],
    });
  }

  const levels = [...new Set(level.values())].sort((a, b) => a - b);
  levels.forEach((lv, i) => {
    const here = components.filter((c) => level.get(c.id) === lv);
    const usedHere = here.flatMap((c) => out(c.id, "depends_on"));
    const sentences = here
      .map((c) => {
        const used = out(c.id, "depends_on").filter((t) => compIds.has(t));
        return used.length ? `${displayName(c)} uses ${list(used.map(name))}.` : "";
      })
      .filter(Boolean);
    const users = [
      ...new Set(
        uses.filter((r) => here.some((c) => c.id === r.target)).map((r) => name(r.source)),
      ),
    ];
    const they = here.length === 1 ? "It" : "They";
    const lead =
      i === 0
        ? `Nothing else in the system uses ${here.length === 1 ? "it" : "them"}, so this is where it starts.`
        : `Used by ${list(users)}.`;
    const end =
      i === levels.length - 1 && levels.length > 1 && !sentences.length
        ? `${they} use${here.length === 1 ? "s" : ""} nothing else, so the stack ends here.`
        : "";
    layers.push({
      id: `level-${lv}`,
      title: levelTitle(i, levels.length),
      text: [`${list(here.map(displayName))}.`, lead, ...sentences.slice(0, 3), end]
        .filter(Boolean)
        .join(" "),
      swatch: "sky",
      entities: here,
      reaches: [...usedHere, ...here.flatMap((c) => out(c.id, "decided_by"))],
    });
  });

  if (decisions.length) {
    const why = decisions
      .map((d) => {
        const by = rels.filter((r) => r.type === "decided_by" && r.target === d.id);
        return by.length ? `${displayName(d)} (for ${list(by.map((r) => name(r.source)))})` : "";
      })
      .filter(Boolean);
    layers.push({
      id: "decisions",
      title: "Why it is built this way",
      text:
        `${plural(decisions.length, "decision")} underneath` +
        (why.length ? `: ${list(why)}.` : ", not yet linked to the parts they shape."),
      swatch: "plum",
      entities: decisions,
      reaches: [],
    });
  }

  return layers;
}
