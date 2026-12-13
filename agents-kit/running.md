# Running and hosting Forma

For whoever works on Forma or runs their own copy. The public site is [forma-xni2.onrender.com](https://forma-xni2.onrender.com/).

## Run it

```sh
pnpm install
pnpm build
node dist/cli.js serve --open           # pick a project in the browser
node dist/cli.js serve . --open         # or open this folder
```

`forma --help` lists the rest, including `forma ask` and `forma idea` for the terminal. On your own computer, Forma also opens local folders, and git's own credentials reach private repos.

## A language model (optional)

Without one, Forma's own rules read the usual ways docs are written: specs with checkboxes, roadmaps, ADRs, Mermaid diagrams. With one, it also reads docs written any other way, shapes ideas, and answers questions more freely. Set any of `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENROUTER_API_KEY` (all have free tiers), or run Ollama. Several keys at once give Amro other models to switch to when one is busy. `FORMA_READ=off` keeps docs from being sent.

## Private repos on a hosted Forma

"Continue with GitHub" needs a GitHub App, made by whoever runs the site:

1. At [github.com/settings/apps/new](https://github.com/settings/apps/new), set the Callback URL and the Setup URL to `https://<your site>/api/github/callback` and check "Redirect on update". Turn off the webhook. Give it read-only access to Contents.
2. Generate a client secret.
3. Set `FORMA_GITHUB_CLIENT_ID`, `FORMA_GITHUB_CLIENT_SECRET` and `FORMA_GITHUB_APP` (the name in `github.com/apps/<name>`). Behind a proxy that changes the address, set `FORMA_PUBLIC_URL` too.

Sign-ins are kept in a sealed cookie (decision 038), sealed with the client secret, or with `FORMA_SECRET` if set; changing it signs everyone out. A pasted fine-grained token that can read Contents works without the app.
