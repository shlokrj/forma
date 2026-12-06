# Decisions

Lightweight log of architecture and product decisions. Add new entries at the bottom.

Template:

```
## NNN: title
- date: YYYY-MM-DD
- status: proposed | accepted | superseded by NNN
- context: why this came up
- decision: what we chose
- consequences: trade-offs and follow-ups
```

---

## 001: markdown is the source of truth

- date: 2026-12-03
- status: accepted
- context: Tools that bring their own spec format force users to change how they work, which is the main thing Forma avoids.
- decision: Forma reads the user's existing Markdown and only ever writes back to it. Any internal model is a derived cache.
- consequences: Extraction must handle messy, free-form docs. Write-back must make minimal, anchored patches.

## 002: every derived claim must cite a source

- date: 2026-12-03
- status: accepted
- context: LLM-based extraction can hallucinate entities and links.
- decision: Every node, edge and status in the project model carries file + line-range sources. Claims without a citation are dropped.
- consequences: The parser must keep positions through every stage. The UI always shows "where did this come from".

## 003: typescript single package to start

- date: 2026-12-03
- status: accepted
- context: Phase 0 needs a working ingest → parse → dump pipeline quickly. A web UI arrives in phase 1.
- decision: One TypeScript ESM package (Node ≥ 20, pnpm). unified/remark for Markdown, vitest for tests, eslint + prettier for quality, tsx for running in dev. Code lives in `src/` and is split by pipeline stage (`ingest/`, `parse/`, and later `model/`, `views/`).
- consequences: Simple to start with. Split into workspaces (`core`, `web`, `cli`) when the web UI lands.

## 004: pnpm instead of npm

- date: 2026-12-03
- status: accepted
- context: npm kept dropping vitest's platform-specific native binding (`@rolldown/binding-darwin-arm64`) on later installs (npm/cli#4828), which broke the test runner.
- decision: Use pnpm (pinned through `packageManager`). Build scripts must be approved explicitly in `pnpm-workspace.yaml` (`allowBuilds`). Only esbuild is approved so far.
- consequences: Contributors need pnpm. Its workspaces make the later split into `core`/`web`/`cli` packages easy.

## 005: web app lives in `web/` inside the single package

- date: 2026-12-05
- status: accepted
- context: Decision 003 planned to split into `core`/`web`/`cli` workspaces when the web UI arrived. In practice the web app only needs the scanner's types and a few pure helpers, and `forma serve` needs the built app next to the cli.
- decision: Keep one package. The React app lives in `web/` (Vite, React 19, React Flow, dagre, react-markdown) and builds to `dist/web`, which `forma serve` serves. The web code imports types (and pure modules with no node imports) from `src/`. Web-only libraries are devDependencies because they are bundled.
- consequences: One install, one version, one test run. Web code must never import modules that use `node:*`. Revisit the split if `core` gets published on its own.
