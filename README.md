# forma

A visual workspace that turns a repo's Markdown docs into a living model of the project, connecting architecture, design, requirements and implementation.

Status: early development (phase 0). See [agents-kit/](agents-kit/) for the vision, architecture and roadmap.

## Usage

```sh
pnpm build
node dist/cli.js serve . --open              # interactive doc map in the browser
node dist/cli.js serve --open                # pick a folder or a GitHub repo from the page
GROQ_API_KEY=… node dist/cli.js serve .      # answer Ask with a free model (or paste a key on the page)
node dist/cli.js .                           # summary of every doc in the terminal
node dist/cli.js . --mermaid                 # doc map as a mermaid flowchart
node dist/cli.js ask . "What is affected if I change the database?"
node dist/cli.js ask . "Which requirements aren't implemented?"
node dist/cli.js https://github.com/owner/repo/tree/main/docs
node dist/cli.js https://github.com/owner/repo/commit/<sha>   # the repo as it was at that commit
```

## Hosting it (Render and similar)

Run Forma as a web service on Node 20 or later, with git installed:

```sh
# build
npx --yes pnpm@11.20.0 install --frozen-lockfile && npx --yes pnpm@11.20.0 build
# start: a repo to show, or none to let visitors open one
node dist/cli.js serve https://github.com/owner/repo --host 0.0.0.0
```

The port comes from `$PORT`, which Render sets. Listening on `0.0.0.0` makes Forma a shared server: visitors can open GitHub links but not folders on the machine it runs on. To answer Ask with a model, set a key such as `GROQ_API_KEY` in the service's environment.

## Development

```sh
pnpm install
pnpm dev <path-or-github-url>         # run the cli from source
pnpm dev serve <path>                 # api on :4321 (serves dist/web if built)
pnpm dev:web                          # vite dev server on :5173, proxies /api to :4321
pnpm test                             # run tests
pnpm lint && pnpm typecheck
pnpm build                            # compile cli to dist/ and web app to dist/web
```
