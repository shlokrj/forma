/**
 * Questions in plain words, answered from the project model. Rules read the question into a query
 * (decision 006); the query is answered with citations.
 */
import type { Entity, EntityType, WorkStatus } from "../model/types.js";
import { displayName, shortLabel, type QueryContext } from "./context.js";
import { about, list, STATUS_NAMES, TYPE_NAMES } from "./describe.js";
import { gaps } from "./gaps.js";
import { impact, targetName } from "./impact.js";
import { findMentions, normalize, type Mention } from "./resolve.js";
import type { Answer, Query, Target } from "./types.js";

export interface Parsed {
  query: Query;
  /** What the question was read as, in words: "What changing Database affects". */
  understood: string;
}

export interface NotUnderstood {
  /** Why the question could not be read, and what would help. */
  reason: string;
}

export type AskResult =
  | ({ question: string; understood: string } & Answer)
  | { question: string; error: string; suggestions: string[] };

const IMPACT =
  /\b(affect(s|ed|ing)?|impact(s|ed)?|break(s|ing)?|ripple|depends? on|relies on|rely on|what uses|who uses|used by|what changes|if (i|we|you|someone) (change|changed|remove|removed|delete|deleted|drop|dropped|rename|renamed|modify|modified|replace|replaced|touch|edit|edited|update|updated|rewrite|refactor)|(changing|removing|deleting|renaming|replacing|refactoring))\b/;

const GAPS =
  /\b(not|never|arent|isnt|wasnt|werent|havent|hasnt|hasn t|haven t|aren t|isn t)\s+(yet\s+)?(been\s+)?(implemented|built|done|finished|complete|completed|covered|started|shipped|ticked|coded|written)\b|\b(unimplemented|unbuilt|missing|gaps?|left|remaining|outstanding|unfinished|incomplete|todo|to do|still open|not in the code)\b/;

const TYPES: [EntityType, RegExp][] = [
  ["ui-component", /\b(design|ui) components?\b|\bdesign system components?\b/],
  ["requirement", /\b(requirements?|reqs?)\b/],
  ["feature", /\bfeatures?\b/],
  ["task", /\btasks?\b/],
  ["component", /\bcomponents?\b|\bservices?\b|\bmodules?\b/],
  ["decision", /\bdecisions?\b|\badrs?\b/],
  ["milestone", /\bmilestones?\b|\breleases?\b/],
  ["event", /\bprogress (entries|entry|log|notes?)\b/],
];

const STATUSES: [WorkStatus, RegExp][] = [
  [
    "in-progress",
    /\bin progress\b|\bongoing\b|\bunder way\b|\bbeing (built|worked on)\b|\bstarted\b/,
  ],
  ["planned", /\bplanned\b|\bupcoming\b|\bscheduled\b|\bfuture\b/],
  ["done", /\bdone\b|\bfinished\b|\bcompleted?\b|\bshipped\b|\bticked off\b/],
  ["open", /\bopen\b|\bpending\b|\bnot started\b/],
];

/** Read a question into a query. Returns why not when it cannot. */
export function parseQuestion(cx: QueryContext, question: string): Parsed | NotUnderstood {
  const mentions = findMentions(cx, question);
  // Intent words are looked for outside the names found: "Password reset" is not a question about
  // resetting.
  let rest = ` ${normalize(question)} `;
  for (const m of mentions) rest = rest.replace(` ${normalize(m.text)} `, " ");
  rest = rest.trim();

  const target = mentions[0]?.target;
  const scope = mentions.find((m) => m.target.kind === "entity" && SCOPES.has(m.type!));
  let type = TYPES.find(([, re]) => re.test(rest))?.[0];
  // "the Tasks feature": the word says what the named thing is, not what to list.
  if (type && scope?.type === type) type = undefined;

  if (IMPACT.test(rest)) {
    if (!target) return { reason: "What would change? Name a feature, component, doc or file." };
    return {
      query: { kind: "impact", target },
      understood: `What changing ${label(cx, mentions[0]!)} affects`,
    };
  }
  if (GAPS.test(rest)) {
    const workType = type === "requirement" || type === "task" ? type : undefined;
    const sc = scope?.target.kind === "entity" ? scope.target.id : undefined;
    return {
      query: {
        kind: "gaps",
        ...(sc ? { scope: sc } : {}),
        ...(workType ? { type: workType } : {}),
      },
      understood: `${workType ? capital(TYPE_NAMES[workType][1]) : "Work"} not built yet${scope ? ` in ${scope.label}` : ""}`,
    };
  }
  // A status said without "not": "which features are done", "what is in progress".
  let status = STATUSES.filter(([, re]) => re.test(rest)).map(([s]) => s);
  // "What's planned in v0.2?" asks what the milestone holds, whatever its state.
  if (scope?.type === "milestone") {
    status = status.filter((s) => s !== "planned");
    type ??= "task";
  }
  if (type || status.length) {
    const sc = scope && scope.target.kind === "entity" ? scope.target.id : undefined;
    const noun = type ? TYPE_NAMES[type][1] : "Items";
    return {
      query: {
        kind: "list",
        ...(type ? { type } : {}),
        ...(status.length ? { status } : {}),
        ...(sc ? { scope: sc } : {}),
      },
      understood: `${capital(noun)}${status.length ? ` ${status.map((s) => STATUS_NAMES[s]).join(" or ")}` : ""}${!scope ? "" : scope.type === "component" ? ` connected to ${scope.label}` : ` in ${scope.label}`}`,
    };
  }
  if (target) {
    return { query: { kind: "about", target }, understood: `About ${label(cx, mentions[0]!)}` };
  }
  return {
    reason:
      "This doesn't name anything in the docs, or ask about what changes, what's left or what there is.",
  };
}

/** Features, milestones and the like: things a question can be asked within. */
const SCOPES = new Set<EntityType>(["feature", "milestone", "requirement", "component"]);

/** Answer a question in words. */
export function ask(cx: QueryContext, question: string): AskResult {
  const q = question.trim();
  const parsed = parseQuestion(cx, q);
  if ("reason" in parsed) return { question: q, error: parsed.reason, suggestions: suggest(cx) };
  return { question: q, understood: parsed.understood, ...run(cx, parsed.query) };
}

/** Answer a query. */
export function run(cx: QueryContext, query: Query): Answer {
  switch (query.kind) {
    case "impact":
      return impact(cx, query.target);
    case "gaps":
      return gaps(cx, query);
    case "list":
      return list(cx, query);
    case "about":
      return about(cx, query.target);
  }
}

/**
 * Questions this project's docs can answer, built from its own names, quoted so a name that reads
 * as a phrase ("Where it could go") reads as a name.
 */
export function suggest(cx: QueryContext): string[] {
  const first = (type: EntityType) => {
    const all = cx.model.entities.filter((e) => e.type === type);
    // The one most connected, as the most interesting to ask about, among names short enough to
    // read as a question ("Unity Catalog Volume videos · labels · features · models" is not).
    const readable = (e: Entity) => e.name.length <= 32 && !/[·|/]/.test(e.name);
    const pool = all.some(readable) ? all.filter(readable) : all;
    return pool.sort((a, b) => degree(cx, b.id) - degree(cx, a.id))[0];
  };
  const component = first("component");
  const feature = first("feature");
  // The next milestone not yet done, by its short label when it has one ("Phase 7").
  const milestones = cx.model.entities.filter((e) => e.type === "milestone");
  const milestone = milestones.find((e) => e.status !== "done") ?? first("milestone");
  const out: string[] = [];
  if (component) out.push(`What is affected if I change “${displayName(component)}”?`);
  out.push(
    cx.model.entities.some((e) => e.type === "requirement")
      ? "Which requirements aren't implemented?"
      : "Which tasks aren't done?",
  );
  if (feature) out.push(`What's left in “${displayName(feature)}”?`);
  if (milestone) {
    const name = shortLabel(milestone) ?? displayName(milestone);
    if (name.length <= 40) out.push(`What's planned in ${name}?`);
  }
  if (cx.model.entities.some((e) => e.type === "feature"))
    out.push("Which features are in progress?");
  return out.slice(0, 5);
}

const degree = (cx: QueryContext, id: string) =>
  (cx.out.get(id)?.length ?? 0) + (cx.in.get(id)?.length ?? 0);

function label(cx: QueryContext, m: Mention): string {
  return m.target.kind === "entity" ? m.label : targetName(cx, m.target as Target);
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
