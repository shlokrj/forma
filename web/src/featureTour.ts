import type { Entity, Finding, SourceAnchor } from "./api";
import { isAlert } from "./checks";
import type { FeatureWorkspace } from "./model";
import type { TourStep } from "./tour";

/** The part of the feature page a stop is about; the page marks each with `data-tour`. */
export type FeatureStop = "head" | "alerts" | "req" | "design" | "deps" | "plan" | "log";

/** Stops in the page's right-hand rail: the caption moves left so it doesn't cover them. */
export const RAIL_STOPS: readonly string[] = ["design", "deps"];

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 4) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

const file = (p: string) => p.split("/").pop() ?? p;
const anchorOf = (e: Entity): SourceAnchor[] => (e.sources[0] ? [e.sources[0].anchor] : []);

const STATUS: Partial<Record<Entity["status"], string>> = {
  done: "done",
  "in-progress": "in progress",
  planned: "planned",
};

/**
 * A walk through one feature, from what it is to its requirements, the code that builds them,
 * its design, what it relies on and where it is on the plan. Each stop says only what the docs
 * and the checks say, cites where, and names the part of the page to look at.
 */
export function featureTour(
  ws: FeatureWorkspace,
  findingsOf: (entityId: string) => Finding[] | undefined,
): (TourStep & { focus: FeatureStop[] })[] {
  const f = ws.feature;
  const steps: (TourStep & { focus: FeatureStop[] })[] = [];
  const stop = (
    id: string,
    title: string,
    text: string,
    focus: FeatureStop,
    cite: SourceAnchor[],
    quote?: TourStep["quote"],
  ) => {
    const seen = new Set<string>();
    const once = cite.filter((a) => {
      const k = `${a.path}:${a.startLine}`;
      return !seen.has(k) && (seen.add(k), true);
    });
    steps.push({ id, title, text, focus: [focus], flow: [], cite: once.slice(0, 4), quote });
  };

  // 1. What it is.
  const status = STATUS[f.status];
  const reqs = ws.requirements.map((r) => r.requirement);
  const done = reqs.filter((r) => r.status === "done");
  stop(
    "what",
    f.name,
    [
      `${f.name} is a feature${status ? `, ${status}` : ""}.`,
      reqs.length ? `${done.length} of ${n(reqs.length, "requirement")} are done.` : "",
      `${n(ws.docs.length, "doc")} describe${ws.docs.length === 1 ? "s" : ""} it: ${list(ws.docs.map(file))}.`,
    ]
      .filter(Boolean)
      .join(" "),
    "head",
    anchorOf(f),
  );

  // 2. What it has to do.
  if (reqs.length) {
    const open = reqs.filter((r) => r.status !== "done");
    stop(
      "requirements",
      "What it has to do",
      [
        done.length ? `Done: ${list(done.map((r) => r.name))}.` : "None is ticked off yet.",
        open.length ? `Not yet: ${list(open.map((r) => r.name))}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      "req",
      reqs.flatMap(anchorOf),
    );
  }

  // 3. The code that builds it: what the checks matched each requirement to.
  if (reqs.length) {
    const matched = reqs
      .map((r) => ({
        r,
        found: (findingsOf(r.id) ?? []).find(
          (x) => x.kind === "work-vs-code" && x.status !== "missing" && x.evidence.length,
        ),
      }))
      .filter((m): m is { r: Entity; found: Finding } => Boolean(m.found));
    if (matched.length) {
      const lines = matched
        .slice(0, 3)
        .map(
          ({ r, found }) =>
            `${r.name} in ${list([...new Set(found.evidence.map((e) => file(e.anchor.path)))])}`,
        );
      const missing = reqs.length - matched.length;
      stop(
        "code",
        "Where the code builds it",
        [
          `Forma matched ${matched.length} of ${n(reqs.length, "requirement")} to code by their words: ${lines.join("; ")}.`,
          missing ? `${n(missing, "other")} didn't match a file.` : "",
          "Each mark under a requirement opens the code.",
        ]
          .filter(Boolean)
          .join(" "),
        "req",
        matched.flatMap(({ found }) => found.evidence.map((e) => e.anchor)),
      );
    }
  }

  // 4. Where the docs and the code disagree about it.
  const alerts = [f, ...reqs].flatMap((e) => (findingsOf(e.id) ?? []).filter(isAlert));
  if (alerts.length) {
    stop(
      "alerts",
      "Where the docs and the code disagree",
      `${n(alerts.length, "thing")} to look at. ${alerts[0]!.message}`,
      "alerts",
      alerts.map((a) => a.claim.anchor),
    );
  }

  // 5. Its design.
  if (ws.designs.length) {
    stop(
      "design",
      "What it looks like",
      `It is designed with ${list(ws.designs.map((d) => d.name))}, from the design docs.`,
      "design",
      ws.designs.flatMap(anchorOf),
    );
  }

  // 6. What it relies on.
  if (ws.components.length || ws.decisions.length) {
    const decided = [
      ...new Map(
        [...ws.components.flatMap((c) => c.decisions), ...ws.decisions].map((d) => [d.id, d]),
      ).values(),
    ];
    stop(
      "relies",
      "What it relies on",
      [
        ws.components.length ? `It uses ${list(ws.components.map((c) => c.component.name))}.` : "",
        decided.length ? `The decisions behind them: ${list(decided.map((d) => d.name))}.` : "",
        "A change to any of these can reach it.",
      ]
        .filter(Boolean)
        .join(" "),
      "deps",
      [...ws.components.map((c) => c.component), ...decided].flatMap(anchorOf),
    );
  }

  // 7. Where it is on the plan.
  const tasks = [...ws.tasks, ...ws.requirements.flatMap((r) => r.tasks)];
  if (ws.milestones.length || tasks.length) {
    const tasksDone = tasks.filter((t) => t.task.status === "done").length;
    stop(
      "plan",
      "Where it is on the plan",
      [
        ws.milestones.length
          ? `It is planned in ${list(
              ws.milestones.map(
                (m) => `${m.name}${STATUS[m.status] ? ` (${STATUS[m.status]})` : ""}`,
              ),
            )}.`
          : "",
        tasks.length ? `${tasksDone} of ${n(tasks.length, "task")} for it are done.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      "plan",
      [...ws.milestones, ...tasks.map((t) => t.task)].flatMap(anchorOf),
    );
  }

  // 8. The latest word on it.
  const latest = ws.events[0];
  if (latest) {
    const item = latest.items[0] ?? latest.event.items[0];
    stop(
      "log",
      "The latest progress",
      `The last progress note that mentions it is from ${latest.event.attrs.date ?? latest.event.name}.`,
      "log",
      anchorOf(latest.event),
      item ? { text: item.text, anchor: item.anchor } : undefined,
    );
  }

  return steps;
}
