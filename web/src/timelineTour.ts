import type { Entity, SourceAnchor } from "./api";
import { displayName, type Timeline, type TimelineMilestone } from "./model";
import type { TourStep } from "./tour";

/** The progress log's part of the page; milestones are marked with their own id. */
export const LOG_STOP = "log";

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 4) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

/** A task named by its first clause, so a list of them stays readable. */
function short(name: string): string {
  const head = name.split(/ \(|; |,? so | - | — /)[0]!.replace(/[.,:;]$/, "");
  if (head.length <= 60) return head;
  return `${head.slice(0, 60).replace(/\s+\S*$/, "")}…`;
}

/** The first sentence of a long note. */
function brief(text: string): string {
  if (text.length <= 160) return text;
  const end = text.search(/[.!?](\s|$)/);
  return end > 0 && end < 240
    ? text.slice(0, end + 1)
    : `${text.slice(0, 160).replace(/\s+\S*$/, "")}…`;
}

const anchorOf = (e: Entity): SourceAnchor[] => (e.sources[0] ? [e.sources[0].anchor] : []);

function tally(ms: TimelineMilestone): { done: number; total: number } {
  if (ms.milestone.progress) return ms.milestone.progress;
  return {
    done: ms.tasks.filter((t) => t.task.status === "done").length,
    total: ms.tasks.length,
  };
}

/**
 * A walk through the plan: where it stands overall, what is done, the milestone being worked
 * on and what is left in it, what comes after, and what the progress log says lately. Each stop
 * says only what the docs say, cites where, and names the milestones or log to look at.
 */
export function timelineTour(t: Timeline): TourStep[] {
  const steps: TourStep[] = [];
  const stop = (
    id: string,
    title: string,
    text: string,
    focus: string[],
    cite: SourceAnchor[],
    quote?: TourStep["quote"],
  ) => {
    const seen = new Set<string>();
    const once = cite.filter((a) => {
      const k = `${a.path}:${a.startLine}`;
      return !seen.has(k) && (seen.add(k), true);
    });
    steps.push({ id, title, text, focus, flow: [], cite: once.slice(0, 4), quote });
  };

  const all = t.milestones;
  const done = all.filter((m) => m.milestone.status === "done");
  const open = all.filter((m) => m.milestone.status !== "done");
  const current = open.find((m) => m.milestone.status === "in-progress") ?? open[0];
  const later = open.filter((m) => m !== current);
  const name = (m: TimelineMilestone) => displayName(m.milestone);
  const latest = t.events[0];

  // 1. Where the plan stands.
  if (all.length) {
    const totals = all.map(tally).reduce((a, b) => ({
      done: a.done + b.done,
      total: a.total + b.total,
    }));
    const roadmaps = new Map<string, SourceAnchor>();
    for (const m of all) {
      const a = m.milestone.sources[0]?.anchor;
      if (a && !roadmaps.has(a.path)) roadmaps.set(a.path, a);
    }
    const inProgress = all.filter((m) => m.milestone.status === "in-progress").length;
    const parts = [
      done.length && `${done.length} done`,
      inProgress && `${inProgress} in progress`,
      open.length - inProgress && `${open.length - inProgress} not started`,
    ].filter((p): p is string => Boolean(p));
    stop(
      "plan",
      "Where the plan stands",
      [
        `The ${roadmaps.size === 1 ? "roadmap has" : `${roadmaps.size} roadmaps have`} ${n(all.length, "milestone")}${parts.length > 1 ? `: ${list(parts)}` : ""}.`,
        totals.total ? `${totals.done} of ${n(totals.total, "task")} are ticked.` : "",
        latest
          ? `The progress log has ${n(t.events.length, "entry", "entries")}${latest.event.attrs.date ? `, the latest from ${latest.event.attrs.date}` : ""}.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      all.map((m) => m.milestone.id),
      [...roadmaps.values()],
    );
  }

  // 2. What is done.
  if (done.length) {
    const tasks = done.reduce((s, m) => s + tally(m).total, 0);
    stop(
      "done",
      "What is done",
      `${list(done.map(name))} ${done.length === 1 ? "is" : "are"} done${tasks ? `, ${n(tasks, "task")} in all` : ""}.`,
      done.map((m) => m.milestone.id),
      done.flatMap((m) => anchorOf(m.milestone)),
    );
  }

  // 3. The milestone being worked on, and what is left in it.
  if (current) {
    const m = current.milestone;
    const { done: d, total } = tally(current);
    const left = current.tasks.filter((x) => x.task.status !== "done");
    const builds = [
      ...new Set(
        current.tasks.flatMap((x) =>
          x.tracks.filter((e) => e.type !== "requirement").map(displayName),
        ),
      ),
    ];
    const started = m.status === "in-progress" || d > 0;
    stop(
      "current",
      started ? "What is being worked on" : "What comes first",
      [
        total
          ? `${d} of ${n(total, "task")} in ${name(current)} ${d === 1 ? "is" : "are"} done.`
          : `${name(current)} is ${started ? "in progress" : "next"}.`,
        left.length ? `Left: ${list(left.map((x) => short(x.task.name)))}.` : "",
        builds.length ? `It works on ${list(builds)}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      [m.id],
      [...anchorOf(m), ...left.flatMap((x) => anchorOf(x.task))],
    );
  }

  // 4. What comes after.
  if (later.length) {
    const sized = later.map((m) => {
      const { total } = tally(m);
      return total ? `${name(m)} (${n(total, "task")})` : name(m);
    });
    stop(
      "later",
      "What comes after",
      `Then ${later.length === 1 ? "comes" : "come"} ${list(sized)}.`,
      later.map((m) => m.milestone.id),
      later.flatMap((m) => anchorOf(m.milestone)),
    );
  }

  // 5. What the log says lately.
  if (latest) {
    const when = latest.event.attrs.date ?? latest.event.attrs.version ?? latest.event.name;
    const first = latest.items[0];
    const before = [
      ...new Set(t.events.map((e) => e.event.attrs.date ?? e.event.attrs.version ?? e.event.name)),
    ]
      .filter((w) => w !== when)
      .slice(0, 3);
    stop(
      "log",
      "The latest progress",
      [
        `The newest entry is ${when}${latest.items.length ? `, with ${n(latest.items.length, "point")}` : ""}.`,
        latest.mentions.length ? `It mentions ${list(latest.mentions.map(displayName))}.` : "",
        before.length ? `Before that: ${list(before)}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      [LOG_STOP],
      anchorOf(latest.event),
      first ? { text: brief(first.item.text), anchor: first.item.anchor } : undefined,
    );
  }

  return steps;
}
