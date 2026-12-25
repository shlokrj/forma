/**
 * The prompt the user gives their own coding agent. Assembled here from the form, never written by
 * a model, so it always says what was picked and answered. Pure: the page builds it as they click.
 */
import type { IdeaAnswer, IdeaForm } from "./types.js";

export interface BriefInput {
  /** The idea in the user's own words. */
  idea: string;
  form: IdeaForm;
  /** Paths of the files to ask for. */
  picked: readonly string[];
  answers?: readonly IdeaAnswer[];
}

const quote = (text: string) =>
  text
    .trim()
    .split(/\r?\n/)
    .map((l) => (l.trim() ? `> ${l.trim()}` : ">"))
    .join("\n");

const list = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

export function buildPrompt({ idea, form, picked, answers = [] }: BriefInput): string {
  const files = form.files.filter((f) => picked.includes(f.path));
  const decided = answers.filter((a) => a.answer.trim());
  const settled = new Set(decided.map((a) => a.ask));
  const open = form.questions.filter((q) => !settled.has(q.ask));
  const one = files.length === 1;
  const out: string[] = [];
  const section = (title: string, ...body: string[]) => out.push(`## ${title}`, ...body);

  out.push(
    `I'm starting a new project${form.name ? ` called ${form.name}` : ""}. Before any code, write ${
      one ? "the doc" : `the ${files.length} docs`
    } listed below in this folder, so that you and I build the same thing.`,
  );

  section("The idea", "In my own words:", quote(idea));
  if (form.by && form.summary) out.push(`In short: ${sentence(form.summary)}`);

  const feature = (f: IdeaForm["features"][number]) =>
    `- ${f.what ? `**${f.name}**: ${sentence(f.what)}` : f.name}`;
  const first = form.features.filter((f) => !f.later);
  const later = form.features.filter((f) => f.later);
  const roadmap = files.find((f) => f.kind === "roadmap");
  if (later.length)
    section(
      "What it does",
      `The first version does only this, so it can be finished:\n\n${first.map(feature).join("\n") || "- (nothing chosen yet: ask me)"}`,
      `Later, once the first version works:\n\n${later.map(feature).join("\n")}`,
      roadmap
        ? `In \`${roadmap.path}\`, the first milestone is the first version and nothing else; the later features go in milestones after it.`
        : "Plan the first version on its own, and the later features after it.",
    );
  else if (form.features.length) section("What it does", form.features.map(feature).join("\n"));

  if (decided.length)
    section("What I've decided", decided.map((a) => `- ${a.ask} ${a.answer.trim()}`).join("\n"));

  if (form.parts.length)
    section(
      "Parts it probably needs",
      "A starting point, not a decision. If you see a simpler way, say so and why before you write it down.",
      form.parts
        .map(
          (p) =>
            `- **${p.name}**: ${sentence(p.what)}${p.uses.length ? ` Uses ${list(p.uses)}.` : ""}`,
        )
        .join("\n"),
    );

  if (open.length)
    section(
      "Ask me first",
      `These are still open. Ask me about them before you write anything, all in one message, with the answer you would pick for each. If I tell you to choose, choose, and write down why${
        picked.includes("docs/decisions.md") ? " in `docs/decisions.md`" : " in the doc it affects"
      }.`,
      open.map((q) => `- ${q.ask}`).join("\n"),
    );

  if (form.rules?.length)
    section(
      "Write these down too",
      "Put each in the file named, in your own words, where it fits:",
      form.rules.map((r) => `- In \`${r.file}\`: ${sentence(r.text)}`).join("\n"),
    );

  section(one ? "The file to write" : "The files to write");
  for (const f of files) {
    out.push(`### \`${f.path}\``, f.why);
    if (f.covers.length) out.push(`Cover:\n\n${f.covers.map((c) => `- ${c}`).join("\n")}`);
    if (f.shape)
      out.push(
        // Four backticks: an outline can hold a diagram with fences of its own.
        `Keep to this outline, with the braces filled in and as many of each part as you need:\n\n\`\`\`\`markdown\n${f.shape}\n\`\`\`\``,
      );
  }

  section(
    "How to write them",
    [
      "- Write for this project only. If a sentence would fit any project, leave it out.",
      "- Keep what I said apart from what you assume: start an assumption with “Assumption:”.",
      "- Call each feature and part by the same name in every file, and link the files to each other with relative links.",
      "- Leave every checkbox unticked. Nothing is built yet.",
      "- If one of these files already exists, read it and add to it instead of replacing it.",
      ...(picked.includes("AGENTS.md")
        ? ["- If you are Claude Code, also add a `CLAUDE.md` whose only line is `@AGENTS.md`."]
        : []),
      `- Stop when the ${one ? "file is" : "files are"} written. List what you assumed, and wait for me before you write code.`,
    ].join("\n"),
  );
  return out.join("\n\n") + "\n";
}
