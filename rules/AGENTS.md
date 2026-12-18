---
description: Zero-footprint personal architecture atlas and legacy guardrail discipline.
---

# vibedebt Rules

1. **Zero-footprint in team repositories**: Never create or commit vibedebt Markdown notes, Atlas files, or config files inside a user's team repository. All vibedebt state lives externally under `~/.vibedebt/` (or the user's configured external Atlas path).
2. **Respect injected Guardrails**: When a `SessionStart` message lists `[vibedebt]` Active Personal Guardrails for the current repository, treat them as hard constraints for new or modified code. Do not replicate listed legacy anti-patterns even when surrounding files use them.
3. **Never interrupt coding with quizzes**: Do not block commits, test runs, or implementation turns with comprehension quizzes. Only run `vibedebt-map` or `vibedebt-sync` when the user asks to map or refresh their Atlas.
4. **No hallucinated anchors**: Whenever referencing code locations in Atlas notes or walkthroughs, cite real file paths and line numbers verified from the workspace.
