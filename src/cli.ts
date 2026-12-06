#!/usr/bin/env node
import { parseArgs } from "node:util";
import { formatScan } from "./format.js";
import { docGraphToMermaid } from "./graph/docgraph.js";
import { scan } from "./scan.js";
import { VERSION } from "./index.js";

const HELP = `forma: visualize the markdown docs of a repo

usage
  forma <path | github-url> [options]

examples
  forma .
  forma ./docs --json > docs.json
  forma https://github.com/owner/repo
  forma https://github.com/owner/repo/tree/main/docs
  forma github:owner/repo#v2

options
  --json              print the full scan as json
  --mermaid           print the doc map as a mermaid flowchart
  --depth <n>         deepest heading level in outlines (default 3)
  --exclude <glob>    gitignore-style pattern to skip (repeatable)
  --no-gitignore      do not respect .gitignore files
  --keep-clone        keep the cloned checkout for github urls and print its path
  --no-color          disable colors (also respects NO_COLOR)
  -h, --help          show this help
  -v, --version       show the version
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

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const isEntry = (() => {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntry) process.exitCode = await main(process.argv.slice(2));
