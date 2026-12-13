<p align="center"><img src="docs/logo.svg" width="96" height="96" alt="forma logo"></p>

<h1 align="center">forma</h1>

<p align="center"><a href="https://forma-xni2.onrender.com/"><strong>forma-xni2.onrender.com</strong></a></p>

Forma is where a project's idea takes form, and where you can see the form of a project you already have.

**Start from an idea.** Describe what you want to make. Forma shows what it's made of, asks what you haven't decided, and gives you one prompt for your coding agent (Claude Code, Cursor or any other) to write the docs.

**Start from a repo.** Paste a GitHub link (a repo, a folder in it, or a commit). Forma reads the Markdown docs and the code beside them, and shows:

- **Docs:** every doc and how they link to each other.
- **Features:** what the product does, with its requirements and the code that builds them.
- **Architecture:** the parts of the system and what uses what, with a guided tour.
- **Timeline:** the roadmap, the progress log, and what to do next.
- **Checks:** where the docs and the code disagree.
- **Amro:** questions in your own words, answered with the lines they come from.

In a group project it also shows who worked on what, and any recent commit can be opened to see the repo as it was then.

## Run it

```sh
pnpm install
pnpm build
node dist/cli.js serve --open           # pick a project in the browser
node dist/cli.js serve . --open         # or open this folder
```

`forma --help` lists the rest, including `forma ask` and `forma idea` for the terminal.

## A language model (optional)

Without one, Forma's own rules read the usual ways docs are written: specs with checkboxes, roadmaps, ADRs, Mermaid diagrams. With one, it also reads docs written any other way, shapes ideas, and answers questions more freely. Set any of `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENROUTER_API_KEY` (all have free tiers), or run Ollama. `FORMA_READ=off` keeps docs from being sent.

## Private repos

Press "Private repo" beside the GitHub link and sign in, with GitHub or with a fine-grained token that can read Contents. Your repos are then listed in the project box. Only you see what you open, and the copy is deleted when you open something else, sign out, or leave for 45 minutes. You stay signed in for 30 days, through restarts, in a sealed cookie only the server can read. On your own computer, git's own credentials already work.

"Continue with GitHub" needs a GitHub App, made by whoever runs the site:

1. At [github.com/settings/apps/new](https://github.com/settings/apps/new), set the Callback URL and the Setup URL to `https://<your site>/api/github/callback` and check "Redirect on update". Turn off the webhook. Give it read-only access to Contents.
2. Generate a client secret.
3. Set `FORMA_GITHUB_CLIENT_ID`, `FORMA_GITHUB_CLIENT_SECRET` and `FORMA_GITHUB_APP` (the name in `github.com/apps/<name>`). Behind a proxy that changes the address, set `FORMA_PUBLIC_URL` too. The sign-in cookie is sealed with the client secret, or with `FORMA_SECRET` if you set one; changing it signs everyone out.

More on how it works is in [agents-kit/](agents-kit/): the architecture, the decisions behind it, and the log of what was done.
