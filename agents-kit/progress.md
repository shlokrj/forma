# Progress

Running log of what has been done. Newest entries at the top. Tick items off in [roadmap.md](roadmap.md) as they are finished.

## Current phase

**Phase 0: foundations**, in progress.

## Log

### 2026-12-03

- `forma` cli (`src/cli.ts`, `src/scan.ts`, `src/format.ts`): `forma <path | github-url>` prints every doc with its title, stats, task progress and heading outline with line ranges, plus broken internal links. Supports `--json`, `--depth`, `--exclude`, `--no-gitignore`, `--keep-clone`. Tested on this repo and a real public GitHub repo.
- GitHub ingestion (`src/ingest/github.ts`): parses repo URLs (`https://`, `git@`, `github:`, `/tree/<ref>/<path>`, `#ref`), shallow-clones with the user's own git credentials into a temp folder, records the commit SHA, then reuses the local walker. `ingest()` accepts either a local path or a GitHub URL.
- Markdown parser (`src/parse/markdown.ts`): front matter, a section tree with unique slugs and line ranges, links (internal/external/anchor, reference-style, resolved to repo paths), task checkboxes, code blocks and tables. Every element carries a `SourceAnchor` (file + lines).
- Switched from npm to pnpm after npm repeatedly dropped native bindings (decision 004).
- Local folder ingestion (`src/ingest/local.ts`): walks a folder, collects `.md`/`.mdx`/`.markdown` files plus agent files (`.cursorrules`, `.cursor/rules/*.mdc`), respects root and nested `.gitignore`, skips vendored/build folders, symlinks and files over 2 MiB.
- Set up the TypeScript project: tsconfig, eslint, prettier, vitest and npm scripts (decision 003).
- Wrote the initial project docs in `agents-kit/`: vision, positioning, architecture, decisions, roadmap, progress and agent conventions.
