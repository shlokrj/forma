<p align="center"><img src="docs/logo.svg" width="96" height="96" alt="forma logo"></p>

<h1 align="center">forma</h1>

<p align="center"><a href="https://forma-xni2.onrender.com/"><strong>forma-xni2.onrender.com</strong></a></p>

Forma is where a project's idea takes form, and where you can see the form of a project you already have.

**Start from an idea.** Describe what you want to make. Forma shows what it's made of, asks what you haven't decided, offers what might be worth adding, suggests the Markdown files worth writing, and gives you one prompt for your coding agent (Claude Code, Cursor or any other) to write them. Open the result in Forma to see it drawn. From the terminal: `claude "$(forma idea 'A phone app for roommates to split chores')"`.

**Start from a repo.** Forma reads its Markdown docs and draws them as a model of the project you can explore. Paste a GitHub link (a repo, a folder in it, or a single commit) and it shows:

- **Docs:** every doc and which ones link to which, searchable down to the text inside them.
- **Features:** what the product does, with its requirements and the code that builds them.
- **Architecture:** the parts of the system and what uses what, with a guided tour.
- **Timeline:** what to do next, the roadmap and the progress log.
- **Checks:** where the docs and the code disagree, such as a value that differs or a file that no longer exists.
- **Ask:** questions in your own words, answered from the docs with the lines they come from.

In a group project, Forma also shows who made what, from the repo's last 500 commits: each person's share and the parts they changed most on the overview, and who worked on each feature and part beside it. A project one person made skips all this. The overview opens the repo as it was at any of those commits, found by message, author or id.

Forma's rules understand the usual ways docs are written: spec sections and checkboxes, roadmaps, ADRs, Mermaid diagrams, spec-kit folders. Docs written any other way are read by a language model when one is connected: set `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENROUTER_API_KEY` (all have free tiers), or run Ollama. The same model gives ideas their form; without one, Forma's own rules do. With more than one key, Forma reads docs with Gemini and answers questions with Groq, and each takes over when the other's free limit runs out. The model reads each doc once and finds its features, components, screens, milestones and decisions, and every one it finds links to the line it came from. The first visit reads in the background while the rules' map shows; after that, only changed docs are read again. `FORMA_READ=off` turns it off.

**Private repos.** Choose "Private repo" next to the GitHub link and sign in, and a private repo opens like any other. Only you see it: on a hosted Forma, every visitor has their own open project. There are two ways to sign in. The first is a fine-grained personal access token with read-only access to Contents, for the repos you choose; this always works. The second is "Continue with GitHub", which needs a GitHub App:

1. At [github.com/settings/apps/new](https://github.com/settings/apps/new), make an app. Set the Callback URL and the Setup URL both to `https://<your site>/api/github/callback`, and check "Redirect on update". Turn off the webhook. Under repository permissions, set Contents to read-only; Metadata is read-only already.
2. Generate a client secret.
3. Set `FORMA_GITHUB_CLIENT_ID`, `FORMA_GITHUB_CLIENT_SECRET` and `FORMA_GITHUB_APP` (the app's name as it appears in `github.com/apps/<name>`) where Forma runs. If the site is behind a proxy that changes its address, set `FORMA_PUBLIC_URL` too.

A sign-in lives in the server's memory for that visit only. Copies of private repos are deleted when the visitor opens another project, signs out, or has been away for 45 minutes. On your own computer, `git`'s own credentials already open the private repos you can reach.
