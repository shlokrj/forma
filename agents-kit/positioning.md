# Positioning

## Landscape

There is real overlap with existing tools. No single Forma feature is new on its own.

| Product      | Main purpose                                                                                  | Overlap with Forma                                                     |
| ------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Mermaid      | Writing and rendering diagrams from text                                                      | Rendering. Mermaid has no project model.                               |
| CodeBoarding | Visualizing the architecture of an existing codebase, PR diffs                                | Architecture views, but built from code, not docs.                     |
| Kiro         | Spec-driven AI development and task management                                                | Links requirements, design and tasks, but needs its own spec workflow. |
| SpecMind     | Keeping architecture docs in sync with the implementation                                     | Verification and drift detection.                                      |
| Spec Kit     | Commands that walk an agent from an idea to a spec, a plan and tasks                          | Idea to docs, but inside its own folder layout and steps.              |
| **Forma**    | Visualizing and exploring the whole development lifecycle through **existing** Markdown files | All of the above, unified, with zero workflow change                   |

## Where Forma differs

1. **Input is whatever Markdown you already have.** Kiro needs its own spec workflow. Forma works on any repo as it is.
2. **Docs come first, code second.** CodeBoarding starts from code. Forma starts from intent (what the docs say) and uses code to check it.
3. **Feature-centric, cross-document model.** Forma does not draw one diagram per file. It recognizes that six files describe the same feature and merges them.
4. **Many views of one model.** Architecture, timeline, dependency graph, UI preview and workflow all come from the same model, so they stay consistent with each other.
5. **Questions, not just pictures.** Impact analysis and gap analysis, with answers cited to files.

6. **It starts at the idea.** Forma helps decide which docs a new project needs and has the user's own agent write them, then reads the result. Other tools do one half or the other.

## Pitch

> An interactive visual workspace that transforms software documentation into a living model of your project, connecting architecture, design, requirements, and implementation in real time, from the first idea on.

Short form: **Figma for software specs, backed by your Markdown.**

## Open questions to validate

- Does any competitor already offer this exact combination? We have not established that none does. Keep checking as we build.
- Is extracting a project model from free-form Markdown reliable enough without user hints?
- Which view brings users back: the feature workspace, drift alerts, or impact questions?
- Do docs written from Forma's prompt make an agent build something better than the idea alone does?
- Is bidirectional sync worth the complexity, or is read-only plus verification enough for v1?
