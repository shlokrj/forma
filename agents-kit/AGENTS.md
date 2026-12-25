# Agent instructions

Rules for any AI coding agent (Claude Code, Cursor, Copilot, Codex, and others) working in this repo.

## Read first

Before starting work, read these files in `agents-kit/`:

1. [vision.md](vision.md): what we're building and why
2. [architecture.md](architecture.md): how it fits together
3. [roadmap.md](roadmap.md): what to build next
4. [progress.md](progress.md): where things stand
5. [decisions.md](decisions.md): choices already made (don't re-litigate them silently)

Working on "I have an idea"? Also read [idea/](idea/README.md): what that section is today and the plan for it.

## Git rules (strict)

- **The repo owner is the only author and committer.** Never add `Co-authored-by:` trailers, "Generated with ..." lines, or any other attribution to an agent or tool. Never change `user.name` or `user.email`.
- **Lowercase conventional commits:** `type(optional-scope): short summary`, all lowercase, imperative mood, no trailing period.
  - Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `style`, `perf`, `build`, `ci`
  - Examples:
    - `feat(parser): keep source line ranges on ast nodes`
    - `fix(ingest): skip node_modules when walking folders`
    - `docs: update roadmap for phase 1`
- **Commit after every completed feature.** Each finished, working unit of work gets its own commit. Don't batch unrelated changes, and don't leave finished work uncommitted.
- Don't push, force-push, or rewrite history unless the owner asks.

## Keeping docs in sync

- When a roadmap item is done, tick it in `roadmap.md` and add a dated entry to `progress.md` in the same commit.
- When you make an architecture or product choice, add an entry to `decisions.md`.
- If the code stops matching `architecture.md`, update the doc. This project is about docs that don't drift, so ours shouldn't either.

## Engineering principles

- Markdown is the source of truth. Derived data is a cache (see decision 001).
- Every extracted claim keeps its source anchor: file and line range (see decision 002).
- Prefer deterministic parsing. Use an LLM only where rules can't do the job, and always ask for structured output.
- Keep views as pure projections of the project model.
