#!/usr/bin/env node
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatAnswer, formatScan } from "./format.js";
import { ask, contextOf, suggest } from "./query/index.js";
import { docGraphToMermaid } from "./graph/docgraph.js";
import { scan } from "./scan.js";
import { serve } from "./server/server.js";
import { buildPrompt, MAX_IDEA, shapeIdea } from "./idea/index.js";
import { createPool } from "./agent/pool.js";
import { connectLines, readHandoffAt, writeAgentConfigs, writeHandoffAt } from "./idea/folder.js";
import { HANDOFF_PATH, makeHandoff, readHandoff, type IdeaHandoff } from "./idea/handoff.js";
import { codeIn, decodeIdea } from "./idea/link.js";
import { readFile } from "node:fs/promises";
import { serveStdio } from "./mcp/server.js";
import { VERSION } from "./index.js";

const HELP = `forma: visualize the markdown docs of a repo

usage
  forma <path | github-url> [options]        print a summary of every doc
  forma serve [path | github-url] [options]  open the web app (pick a project there if none given)
  forma ask <path | github-url> "<question>"  answer a question from the docs and code
  forma idea "<your idea>"                   print a prompt that has your agent write the docs
  forma idea "<your idea>" --start           start it in this folder, for an agent to pick up
  forma start <link | idea.json>             start an idea from Forma's site in this folder
  forma mcp [path]                           an MCP server for your coding agent (decision 045)

examples
  forma .
  forma ./docs --json > docs.json
  forma . --mermaid > docs-map.mmd
  forma https://github.com/owner/repo/tree/main/docs
  forma serve . --open
  forma serve --open
  forma serve github:owner/repo#v2 --port 5000
  forma ask . "What is affected if I change the database?"
  forma ask . "Which requirements aren't implemented?"
  claude "$(forma idea 'A phone app for roommates to split chores')"

options
  --json              print the full scan (or the shaped idea) as json
  --mermaid           print the doc map as a mermaid flowchart
  --depth <n>         deepest heading level in outlines (default 3)
  --exclude <glob>    gitignore-style pattern to skip (repeatable)
  --no-gitignore      do not respect .gitignore files
  --keep-clone        keep the cloned checkout for github urls and print its path
  --no-color          disable colors (also respects NO_COLOR)
  -h, --help          show this help
  -v, --version       show the version

serve options
  --port <n>          port to listen on (default $PORT, else 4321; next free port if taken)
  --host <addr>       address to listen on (default 127.0.0.1; 0.0.0.0 to serve others,
                      which opens GitHub links only)
  --open              open the doc map in your browser
  --no-watch          do not scan again when files change (github: new commits)

idea options
  --start             write the idea to .forma/idea.json here, and add forma's MCP server to
                      .mcp.json (Claude Code) and .vscode/mcp.json (VS Code)
`;

export async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      allowNegative: true,
      options: {
        json: { type: "boolean", default: false },
        mermaid: { type: "boolean", default: false },
        depth: { type: "string" },
        exclude: { type: "string", multiple: true },
        gitignore: { type: "boolean", default: true },
        "keep-clone": { type: "boolean", default: false },
        port: { type: "string" },
        host: { type: "string" },
        open: { type: "boolean", default: false },
        watch: { type: "boolean", default: true },
        start: { type: "boolean", default: false },
        color: { type: "boolean" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (err) {
    process.stderr.write(`forma: ${(err as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;

  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (positionals[0] === "serve") {
    if (positionals.length > 2) {
      process.stderr.write(`forma: serve takes one path or github url, or none\n\n${HELP}`);
      return 2;
    }
    // Hosts like Render say which port to use in $PORT.
    const port =
      values.port !== undefined
        ? Number(values.port)
        : process.env.PORT
          ? Number(process.env.PORT)
          : 4321;
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      process.stderr.write("forma: --port must be a whole number from 0 to 65535\n");
      return 2;
    }
    return runServe(positionals[1], {
      port,
      host: values.host,
      open: values.open,
      exclude: values.exclude,
      respectGitignore: values.gitignore,
      watch: values.watch,
    });
  }

  if (positionals[0] === "ask") {
    if (positionals.length < 2 || positionals.length > 3) {
      process.stderr.write(`forma: ask expects a path or github url, then a question\n\n${HELP}`);
      return 2;
    }
    return runAsk(positionals[1]!, positionals[2], {
      json: values.json,
      color: values.color ?? (Boolean(process.stdout.isTTY) && !process.env.NO_COLOR),
      exclude: values.exclude,
      respectGitignore: values.gitignore,
    });
  }

  if (positionals[0] === "idea") {
    if (positionals.length !== 2) {
      process.stderr.write(`forma: idea expects your idea in quotes\n\n${HELP}`);
      return 2;
    }
    return runIdea(positionals[1]!, { json: values.json, start: values.start });
  }

  if (positionals[0] === "start") {
    if (positionals.length !== 2) {
      process.stderr.write(`forma: start expects the idea's link, or its file\n\n${HELP}`);
      return 2;
    }
    return runStart(positionals[1]!);
  }

  if (positionals[0] === "mcp") {
    if (positionals.length > 2) {
      process.stderr.write(`forma: mcp takes one folder, or none for this one\n\n${HELP}`);
      return 2;
    }
    await serveStdio({ root: path.resolve(positionals[1] ?? ".") });
    return 0;
  }

  if (positionals.length !== 1) {
    process.stderr.write(`forma: expected exactly one path or github url\n\n${HELP}`);
    return 2;
  }

  const depth = values.depth === undefined ? 3 : Number(values.depth);
  if (!Number.isInteger(depth) || depth < 1 || depth > 6) {
    process.stderr.write("forma: --depth must be a whole number from 1 to 6\n");
    return 2;
  }

  try {
    const result = await scan(positionals[0]!, {
      exclude: values.exclude,
      respectGitignore: values.gitignore,
      keepClone: values["keep-clone"],
    });
    if (values.json && values.mermaid) {
      process.stderr.write("forma: use either --json or --mermaid, not both\n");
      return 2;
    }
    if (values.mermaid) {
      process.stdout.write(docGraphToMermaid(result.graph));
    } else if (values.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      const color = values.color ?? (Boolean(process.stdout.isTTY) && !process.env.NO_COLOR);
      process.stdout.write(formatScan(result, { color, maxDepth: depth }));
      if (values["keep-clone"] && result.source.type === "github") {
        process.stdout.write(`clone kept at ${result.root}\n`);
      }
    }
    return 0;
  } catch (err) {
    process.stderr.write(`forma: ${(err as Error).message}\n`);
    return 1;
  }
}

async function runAsk(
  input: string,
  question: string | undefined,
  opts: { json: boolean; color: boolean; exclude?: string[]; respectGitignore: boolean },
): Promise<number> {
  try {
    const result = await scan(input, {
      exclude: opts.exclude,
      respectGitignore: opts.respectGitignore,
    });
    const cx = contextOf(result);
    if (!question?.trim()) {
      process.stdout.write(
        `Ask a question in quotes. Questions these docs can answer:\n${suggest(cx)
          .map((q) => `  ${q}`)
          .join("\n")}\n`,
      );
      return 0;
    }
    const answer = ask(cx, question);
    process.stdout.write(
      opts.json
        ? JSON.stringify(answer, null, 2) + "\n"
        : formatAnswer(answer, { color: opts.color }),
    );
    return "error" in answer ? 1 : 0;
  } catch (err) {
    process.stderr.write(`forma: ${(err as Error).message}\n`);
    return 1;
  }
}

/** Writes the idea into this folder and connects the agents here, never over another idea. */
async function startHere(idea: IdeaHandoff): Promise<number> {
  const root = process.cwd();
  if (await readHandoffAt(root)) {
    process.stderr.write(
      `forma: there is already an idea here (${HANDOFF_PATH}); start a new one in an empty folder\n`,
    );
    return 1;
  }
  await writeHandoffAt(root, idea);
  const configs = await writeAgentConfigs(root);
  const lines = connectLines();
  process.stdout.write(
    [
      `Started in ${root}:`,
      `  ${HANDOFF_PATH}  the idea, for your agent`,
      ...configs.map(
        (c) =>
          `  ${c.file.padEnd(17)} ${c.state === "kept" ? `left alone: ${c.note}` : `connects ${c.for}`}`,
      ),
      "",
      "Open your agent here and ask it to write the docs. Forma is connected in Claude Code and",
      "VS Code already. For Codex:",
      `  ${lines.codex}`,
      "",
    ].join("\n"),
  );
  return 0;
}

/** An idea from Forma's site: its link, which carries it, or the file downloaded from there. */
async function runStart(from: string): Promise<number> {
  let idea: IdeaHandoff | { error: string };
  const code = codeIn(from);
  if (/\.json$/i.test(from) || !code) {
    try {
      idea = readHandoff(JSON.parse(await readFile(path.resolve(from), "utf8")));
    } catch {
      idea = { error: `${from} is neither a link to an idea nor an idea's file` };
    }
  } else idea = await decodeIdea(code);
  if ("error" in idea) {
    process.stderr.write(`forma: ${idea.error}\n`);
    return 1;
  }
  return startHere(idea);
}

/** The prompt goes to stdout on its own, so it can be handed to an agent. */
async function runIdea(text: string, opts: { json: boolean; start: boolean }): Promise<number> {
  if (text.trim().split(/\s+/).length < 3 || text.length > MAX_IDEA) {
    process.stderr.write(
      `forma: describe the idea in a sentence or more, up to ${MAX_IDEA} characters\n`,
    );
    return 2;
  }
  const form = await shapeIdea({ text, pool: createPool({ env: process.env }) });
  process.stderr.write(
    form.by
      ? `forma: shaped by ${form.by.provider} (${form.by.model})\n`
      : `forma: shaped by forma's own rules${form.note ? `. ${form.note}` : ""}\n`,
  );
  const picked = form.files.filter((f) => f.picked).map((f) => f.path);
  if (opts.start) return startHere(makeHandoff({ text, form }));
  process.stdout.write(
    opts.json ? JSON.stringify(form, null, 2) + "\n" : buildPrompt({ idea: text, form, picked }),
  );
  return 0;
}

function openInBrowser(url: string) {
  const [cmd, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  execFile(cmd, args as string[], () => {});
}

async function runServe(
  input: string | undefined,
  opts: {
    port: number;
    host?: string;
    open: boolean;
    exclude?: string[];
    respectGitignore: boolean;
    watch: boolean;
  },
): Promise<number> {
  if (input) process.stderr.write(`forma: scanning ${input}…\n`);
  let running;
  try {
    running = await serve({
      input,
      port: opts.port,
      host: opts.host,
      scanOptions: { exclude: opts.exclude, respectGitignore: opts.respectGitignore },
      watch: opts.watch,
    });
  } catch (err) {
    process.stderr.write(`forma: ${(err as Error).message}\n`);
    return 1;
  }
  const live = !input
    ? "open a folder or a github repo from the page, "
    : !opts.watch
      ? ""
      : /^(https?:\/\/)?(www\.)?github\.com\/|^github:/.test(input)
        ? "checking github for new commits, "
        : "scanning again when files change, ";
  process.stdout.write(`forma doc map running at ${running.url}\n(${live}press ctrl+c to stop)\n`);
  if (opts.open) openInBrowser(running.url);

  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await running.close();
  return 0;
}

const isEntry = (() => {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntry) process.exitCode = await main(process.argv.slice(2));
